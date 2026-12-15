import { useState, useEffect } from 'react';
import { BACKEND_URL } from '../services/api';
import { useNavigate } from 'react-router-dom';
import ConfirmDialog from '../components/ConfirmDialog';
import { RatingBadge, RatingFaceStrip, toRating } from '../components/tickets/RatingFaces';
import '../styles/MyTicketsPage.css';

interface Ticket {
  id: string;
  title: string;
  status: string;
  priority: string;
  department?: string;
  category?: string;
  created_at: string;
  updated_at: string;
  sla_due_at?: string | null;
  resolved_at?: string | null;
  closed_at?: string | null;
  rating?: number | string | null;
}

type StatusTone = 'new' | 'progress' | 'you' | 'waiting' | 'done' | 'closed';

// Rótulos escritos para quem pediu, não para quem atende.
const PUBLIC_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  open: { label: 'Recebido', tone: 'new' },
  in_progress: { label: 'Em atendimento', tone: 'progress' },
  waiting_user: { label: 'Aguardando você', tone: 'you' },
  aguardando_confirmacao: { label: 'Confirme a solução', tone: 'you' },
  aguardando_aquisicao: { label: 'Aguardando compra', tone: 'waiting' },
  aguardando_terceiros: { label: 'Aguardando fornecedor', tone: 'waiting' },
  resolved: { label: 'Resolvido', tone: 'done' },
  closed: { label: 'Concluído', tone: 'closed' },
  cancelled: { label: 'Encerrado por você', tone: 'closed' },
};

// `fetch` rejeita com TypeError quando não há conexão com o servidor.
const OFFLINE_MESSAGE = 'Sem conexão com o portal. Confira sua internet e tente de novo.';

// Em que trecho da jornada o chamado está: 1 recebido, 2 andando, 3 concluído.
const TONE_STAGE: Record<StatusTone, number> = { new: 1, progress: 2, you: 2, waiting: 2, done: 3, closed: 3 };

const DEPARTMENT_LABEL: Record<string, string> = {
  ti: 'TI',
  administrativo: 'Administrativo',
  rh: 'RH',
};

/** "há 3 h", "ontem", "há 5 dias": quando o chamado mexeu pela última vez. */
const updatedAgo = (iso?: string): string => {
  if (!iso) return '';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (Number.isNaN(mins)) return '';
  if (mins < 1) return 'agora há pouco';
  if (mins < 60) return `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 30) return `há ${days} dias`;
  return `em ${new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })}`;
};

/**
 * Concluído pela equipe, sem nota e recente: entra em "Avalie o atendimento".
 * Depois de 30 dias o convite some da lista (a página do chamado ainda aceita
 * a nota), para não acumular pedidos antigos no topo.
 */
const RATING_INVITE_DAYS = 30;
const needsRating = (t: Ticket): boolean => {
  if (!['closed', 'resolved'].includes(t.status) || toRating(t.rating) !== null) return false;
  const endedAt = new Date(t.closed_at || t.resolved_at || t.updated_at).getTime();
  return Number.isFinite(endedAt) && Date.now() - endedAt <= RATING_INVITE_DAYS * 86400000;
};

type GroupKey = 'you' | 'rate' | 'active' | 'done';

/** Agrupamento da lista: o que depende da pessoa primeiro, o concluído por último. */
const GROUPS: Array<{ key: GroupKey; title: string }> = [
  { key: 'you', title: 'Precisam de você' },
  { key: 'rate', title: 'Avalie o atendimento' },
  { key: 'active', title: 'Em andamento' },
  { key: 'done', title: 'Concluídos' },
];

const formatSla = (slaDueAt: string | null | undefined): { text: string; late: boolean } | null => {
  if (!slaDueAt) return null;

  const diffMs = new Date(slaDueAt).getTime() - Date.now();
  if (diffMs <= 0) return { text: 'Passou do prazo previsto', late: true };

  const diffHours = diffMs / (1000 * 60 * 60);
  if (diffHours < 24) return { text: `Previsão: em até ${Math.max(1, Math.ceil(diffHours))}h`, late: false };

  const dueDate = new Date(slaDueAt);
  return { text: `Previsão: até ${dueDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`, late: false };
};

const normalizeTickets = (data: any): Ticket[] => {
  if (data?.data && Array.isArray(data.data)) return data.data;
  if (Array.isArray(data)) return data;
  return [];
};

export default function MyTicketsPage() {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [searchEmail, setSearchEmail] = useState('');
  const [searchCode, setSearchCode] = useState('');
  const [changeEmailConfirm, setChangeEmailConfirm] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const confirmChangeEmail = () => {
    localStorage.removeItem('user_token');
    localStorage.removeItem('ticket_email');
    setEmail('');
    setTickets([]);
    setShowEmailForm(true);
    setError('');
    setChangeEmailConfirm(false);
  };

  useEffect(() => {
    // O RH usa esta tela para acompanhar o que pediu a outras equipes; as
    // demais equipes internas seguem para a própria central.
    const isInternalUser = !!localStorage.getItem('internal_token');
    const isRhStaff = (() => {
      try {
        return JSON.parse(localStorage.getItem('internal_user') || 'null')?.role === 'rh_staff';
      } catch {
        return false;
      }
    })();
    if (isInternalUser && !isRhStaff) {
      navigate('/admin/chamados', { replace: true });
      return;
    }

    const storedEmail = localStorage.getItem('ticket_email');
    const storedToken = localStorage.getItem('user_token');

    if (storedEmail && storedToken) {
      setEmail(storedEmail);
      fetchTickets(storedToken);
    } else {
      let accountEmail = '';
      try {
        accountEmail = JSON.parse(localStorage.getItem('internal_user') || 'null')?.email || '';
      } catch { /* sem conta interna */ }
      setSearchEmail(storedEmail || accountEmail);
      setShowEmailForm(true);
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    const token = localStorage.getItem('user_token');
    if (!token || showEmailForm) return;

    const refresh = () => fetchTickets(token, { quiet: true });
    const interval = window.setInterval(refresh, 30000);

    return () => {
      window.clearInterval(interval);
    };
  }, [showEmailForm]);

  const requestAccess = async (address: string) => {
    const response = await fetch(`${BACKEND_URL}/api/public-auth/public-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: address, name: address.split('@')[0] || 'Visitante' }),
    });
    if (!response.ok) {
      throw new Error('Não encontramos chamados com este e-mail. Confira se é o mesmo usado ao abrir o chamado.');
    }
    const { user_token } = await response.json();
    return user_token as string;
  };

  // Um formulário só: com protocolo, abre direto o chamado; sem ele, lista todos.
  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const address = searchEmail.trim();
    const code = searchCode.trim().toLowerCase();

    if (!address) {
      setError('Informe o e-mail usado para abrir o chamado.');
      return;
    }
    if (code && code.length < 8) {
      setError('O protocolo tem 8 caracteres, como E0743972.');
      return;
    }

    try {
      setLoading(true);
      setError('');
      const userToken = await requestAccess(address);

      if (!code) {
        localStorage.setItem('user_token', userToken);
        localStorage.setItem('ticket_email', address);
        setEmail(address);
        setShowEmailForm(false);
        await fetchTickets(userToken);
        return;
      }

      const ticketsResponse = await fetch(`${BACKEND_URL}/api/tickets`, {
        headers: { 'Content-Type': 'application/json', 'X-User-Token': userToken },
      });
      if (!ticketsResponse.ok) throw new Error('Não foi possível buscar seus chamados agora. Tente de novo em instantes.');

      const userTickets = normalizeTickets(await ticketsResponse.json());
      const foundTicket = userTickets.find((t) =>
        code.length === 8 ? t.id.substring(0, 8).toLowerCase() === code : t.id.toLowerCase() === code,
      );

      if (!foundTicket) {
        throw new Error('Este protocolo não pertence a um chamado deste e-mail. Confira os dois e tente de novo.');
      }

      localStorage.setItem('user_token', userToken);
      localStorage.setItem('ticket_email', address);
      navigate(`/chamado/${foundTicket.id}`);
    } catch (err: any) {
      setError(err instanceof TypeError ? OFFLINE_MESSAGE : err.message || 'Não foi possível buscar seus chamados agora.');
      setLoading(false);
    }
  };

  const fetchTickets = async (token: string, { quiet = false } = {}) => {
    try {
      if (!quiet) setLoading(true);
      const response = await fetch(`${BACKEND_URL}/api/tickets`, {
        headers: { 'Content-Type': 'application/json', 'X-User-Token': token },
      });

      if (!response.ok) {
        throw new Error('Não foi possível carregar seus chamados. Tente de novo em instantes.');
      }

      setTickets(normalizeTickets(await response.json()));
      setError('');
    } catch (err: any) {
      setError(err instanceof TypeError ? OFFLINE_MESSAGE : err.message || 'Não foi possível carregar seus chamados.');
    } finally {
      setLoading(false);
    }
  };

  const toneOf = (status: string): StatusTone => PUBLIC_STATUS[status]?.tone ?? 'closed';
  const groupOf = (t: Ticket): GroupKey => {
    const tone = toneOf(t.status);
    if (tone === 'you') return 'you';
    if (needsRating(t)) return 'rate';
    return TONE_STAGE[tone] === 3 ? 'done' : 'active';
  };
  const waitingOnYou = tickets.filter((t) => toneOf(t.status) === 'you').length;
  const finished = tickets.filter((t) => TONE_STAGE[toneOf(t.status)] === 3).length;
  const ongoing = tickets.length - finished - waitingOnYou;

  return (
    <div className="pub-page mtk">
      <section className="mtk-hero pub-aurora">
        <div className="pub-wrap mtk-wrap mtk-hero__inner">
          <h1>Meus chamados</h1>
          {email ? (
            <div className="mtk-who">
              <i className="ti ti-mail" aria-hidden="true" />
              <span>{email}</span>
              <button type="button" onClick={() => setChangeEmailConfirm(true)}>Trocar e-mail</button>
            </div>
          ) : (
            <p>Veja em que etapa está cada pedido que você fez.</p>
          )}

          {!showEmailForm && !loading && tickets.length > 0 && (
            <dl className="mtk-stats">
              <div className={waitingOnYou > 0 ? 'is-alert' : ''}>
                <dt>Precisam de você</dt>
                <dd>{waitingOnYou}</dd>
              </div>
              <div>
                <dt>Em andamento</dt>
                <dd>{ongoing}</dd>
              </div>
              <div>
                <dt>Concluídos</dt>
                <dd>{finished}</dd>
              </div>
            </dl>
          )}
        </div>
      </section>

      <div className="pub-wrap mtk-wrap mtk-body">

        {error && (
          <div className="pub-alert mtk-alert" role="alert">
            <i className="ti ti-alert-circle" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {showEmailForm && (
          <form onSubmit={handleLookup} className="mtk-lookup" noValidate>
            <div className="pub-field">
              <label htmlFor="mtk-email">E-mail usado no chamado</label>
              <input
                id="mtk-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="off"
                placeholder="nome@exemplo.com"
                value={searchEmail}
                onChange={(e) => setSearchEmail(e.target.value)}
                required
              />
            </div>
            <div className="pub-field">
              <label htmlFor="mtk-code">
                Protocolo <span className="pub-field__optional">(opcional)</span>
              </label>
              <input
                id="mtk-code"
                type="text"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="E0743972"
                maxLength={36}
                value={searchCode}
                onChange={(e) => setSearchCode(e.target.value.toUpperCase())}
                aria-describedby="mtk-code-hint"
              />
              <span id="mtk-code-hint" className="pub-field__hint">
                Com o protocolo, abrimos direto aquele chamado.
              </span>
            </div>
            <button type="submit" className="pub-btn pub-btn--primary pub-btn--block" disabled={loading}>
              {loading ? 'Buscando…' : searchCode.trim() ? 'Abrir chamado' : 'Ver meus chamados'}
            </button>
            <p className="mtk-lookup__alt">
              Ainda não pediu nada? <a href="/abrir-chamado">Abrir um chamado</a>
            </p>
          </form>
        )}

        {!showEmailForm && loading && (
          <ul className="mtk-list" aria-busy="true" aria-label="Carregando chamados">
            {[0, 1, 2].map((n) => <li key={n} className="mtk-skeleton" />)}
          </ul>
        )}

        {!showEmailForm && !loading && tickets.length === 0 && !error && (
          <div className="mtk-empty">
            <h2>Nenhum chamado com este e-mail</h2>
            <p>Quando você abrir um chamado, ele aparece aqui com cada etapa do atendimento.</p>
            <a href="/abrir-chamado" className="pub-btn pub-btn--primary">Abrir um chamado</a>
          </div>
        )}

        {!showEmailForm && !loading && tickets.length > 0 && GROUPS.map((group) => {
          const items = [...tickets]
            .filter((t) => groupOf(t) === group.key)
            .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
          if (!items.length) return null;

          // Concluídos ficam recolhidos quando há algo em aberto: a lista
          // existe para acompanhar o que ainda anda.
          const hasOpen = tickets.some((t) => TONE_STAGE[toneOf(t.status)] < 3);
          const collapsed = group.key === 'done' && hasOpen && !showDone;

          return (
            <section key={group.key} className={`mtk-group mtk-group--${group.key}`} aria-labelledby={`mtk-group-${group.key}`}>
              <h2 id={`mtk-group-${group.key}`} className="mtk-group__title">
                {group.title}
                <span className="mtk-group__count">{items.length}</span>
              </h2>

              {collapsed ? (
                <button type="button" className="mtk-more" onClick={() => setShowDone(true)}>
                  Mostrar {items.length === 1 ? 'o chamado concluído' : `os ${items.length} chamados concluídos`}
                  <i className="ti ti-chevron-down" aria-hidden="true" />
                </button>
              ) : (
                <ul className="mtk-list">
                  {items.map((ticket) => {
                    const status = PUBLIC_STATUS[ticket.status] ?? { label: ticket.status, tone: 'closed' as StatusTone };
                    const stage = TONE_STAGE[status.tone];
                    const invite = group.key === 'rate';
                    const rating = toRating(ticket.rating);
                    // Em espera externa o prazo está pausado: mostrar previsão enganaria.
                    const sla = ['new', 'progress'].includes(status.tone) ? formatSla(ticket.sla_due_at) : null;
                    const dept = ticket.department && DEPARTMENT_LABEL[ticket.department] ? ticket.department : null;
                    return (
                      <li key={ticket.id}>
                        <a
                          href={invite ? `/chamado/${ticket.id}#avaliar` : `/chamado/${ticket.id}`}
                          className={`mtk-item mtk-item--${invite ? 'you mtk-item--rate' : status.tone}`}
                        >
                          <span className="mtk-item__top">
                            <span className={`mtk-status mtk-status--${invite ? 'you' : status.tone}`}>
                              {invite ? 'Concluído · falta avaliar' : status.label}
                            </span>
                            <span className="mtk-item__when">Atualizado {updatedAgo(ticket.updated_at)}</span>
                          </span>
                          <strong className="mtk-item__title">{ticket.title}</strong>
                          <span className="mtk-item__meta">
                            {dept && <span className={`mtk-team mtk-team--${dept}`}>{DEPARTMENT_LABEL[dept]}</span>}
                            <span>Protocolo {ticket.id.substring(0, 8).toUpperCase()}</span>
                          </span>
                          {invite ? (
                            <span className="mtk-rate">
                              <RatingFaceStrip />
                              <span>Como foi o atendimento? Escolha uma carinha</span>
                            </span>
                          ) : (
                            <span className="mtk-track" aria-hidden="true">
                              {[1, 2, 3].map((n) => (
                                <span key={n} className={n <= stage ? 'is-on' : ''} />
                              ))}
                            </span>
                          )}
                          {rating !== null && (
                            <span className="mtk-item__rated">
                              <RatingBadge value={rating} size="sm" caption="Sua avaliação:" />
                            </span>
                          )}
                          {sla && <span className={`mtk-item__sla ${sla.late ? 'is-late' : ''}`}>{sla.text}</span>}
                          <i className="ti ti-chevron-right mtk-item__chevron" aria-hidden="true" />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <ConfirmDialog
        isOpen={changeEmailConfirm}
        title="Trocar de e-mail?"
        message="Você volta para a busca e pode ver os chamados de outro e-mail."
        confirmText="Trocar e-mail"
        cancelText="Cancelar"
        type="warning"
        onConfirm={confirmChangeEmail}
        onCancel={() => setChangeEmailConfirm(false)}
      />
    </div>
  );
}
