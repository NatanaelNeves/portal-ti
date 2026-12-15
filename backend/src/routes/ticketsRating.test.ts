import request from 'supertest';
import express from 'express';
import ticketsRouter from './tickets';
import { database } from '../database/connection';

/**
 * Avaliação do atendimento (carinhas de 1 a 5).
 *
 * Sem PostgreSQL neste ambiente: o banco é um dublê que responde por padrão de
 * SQL. O que se verifica é quem pode avaliar e quando. A regra mudou: antes só
 * o chamado confirmado pela pessoa aceitava nota; agora todo atendimento
 * concluído aceita, inclusive o encerrado pela equipe ou fechado sozinho.
 */

jest.mock('../database/connection');
jest.mock('../services/emailService', () => ({
  EmailService: { sendEmail: jest.fn().mockResolvedValue(undefined) },
}));

const app = express();
app.use(express.json());
app.use('/api/tickets', ticketsRouter);

const REQUESTER = 'requester-1';

type Row = Record<string, any>;

function fakeDb(ticket: Row | null) {
  const statements: Array<{ sql: string; params?: any[] }> = [];
  const query = jest.fn(async (sql: string, params?: any[]) => {
    const flat = sql.replace(/\s+/g, ' ').trim();
    statements.push({ sql: flat, params });
    if (flat.includes('FROM public_users')) {
      return { rows: params?.[0] === 'good-token' ? [{ id: REQUESTER }] : [] };
    }
    if (flat.startsWith('SELECT * FROM tickets WHERE id = $1')) {
      return { rows: ticket ? [ticket] : [] };
    }
    if (flat.startsWith('UPDATE tickets')) {
      return { rows: [{ id: ticket?.id, rating: params?.[0], feedback: params?.[1], rated_at: new Date().toISOString() }] };
    }
    return { rows: [], rowCount: 0 };
  });
  (database.query as jest.Mock).mockImplementation(query);
  const update = () => statements.find((s) => s.sql.startsWith('UPDATE tickets'));
  return { statements, update };
}

const closedTicket = (overrides: Row = {}): Row => ({
  id: 't-1',
  title: 'Impressora não imprime',
  status: 'closed',
  requester_id: REQUESTER,
  confirmed_resolved: true,
  auto_closed: false,
  rating: null,
  rated_at: null,
  ...overrides,
});

const rate = (body: Row, token = 'good-token') =>
  request(app).post('/api/tickets/t-1/rating').set('X-User-Token', token).send(body);

describe('POST /:id/rating', () => {
  beforeEach(() => jest.clearAllMocks());

  it('registra a nota e o comentário de um chamado confirmado', async () => {
    const db = fakeDb(closedTicket());

    const res = await rate({ rating: 5, feedback: 'Resolveram rápido' });

    expect(res.status).toBe(201);
    expect(db.update()?.params).toEqual([5, 'Resolveram rápido', 't-1']);
    expect(db.statements.some((s) => s.sql.includes("'rating_submitted'"))).toBe(true);
  });

  it('aceita nota de chamado que fechou sozinho depois de dois dias sem confirmação', async () => {
    const db = fakeDb(closedTicket({ confirmed_resolved: null, auto_closed: true }));

    const res = await rate({ rating: 2 });

    expect(res.status).toBe(201);
    expect(db.update()?.params).toEqual([2, null, 't-1']);
  });

  it('aceita nota de chamado que a equipe encerrou sem pedir confirmação', async () => {
    const db = fakeDb(closedTicket({ confirmed_resolved: null }));

    const res = await rate({ rating: 4 });

    expect(res.status).toBe(201);
    expect(db.update()).toBeDefined();
  });

  it.each(['open', 'in_progress', 'aguardando_confirmacao', 'cancelled'])(
    'recusa nota enquanto o chamado está %s',
    async (status) => {
      const db = fakeDb(closedTicket({ status }));

      const res = await rate({ rating: 3 });

      expect(res.status).toBe(400);
      expect(db.update()).toBeUndefined();
    },
  );

  it('não deixa avaliar duas vezes', async () => {
    const db = fakeDb(closedTicket({ rating: 4, rated_at: '2026-12-01T10:00:00Z' }));

    const res = await rate({ rating: 1 });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/já foi avaliado/);
    expect(db.update()).toBeUndefined();
  });

  it('só quem pediu pode avaliar', async () => {
    const db = fakeDb(closedTicket({ requester_id: 'outra-pessoa' }));

    const res = await rate({ rating: 5 });

    expect(res.status).toBe(403);
    expect(db.update()).toBeUndefined();
  });

  it('recusa nota fora de 1 a 5', async () => {
    const db = fakeDb(closedTicket());

    const res = await rate({ rating: 6 });

    expect(res.status).toBe(400);
    expect(db.update()).toBeUndefined();
  });
});
