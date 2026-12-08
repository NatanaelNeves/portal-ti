import multer from 'multer';
import type { Request } from 'express';
import path from 'path';
import fs from 'fs';

// Criar diretório de uploads se não existir
const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Subdiretórios para diferentes tipos
const equipmentPhotosDir = path.join(uploadDir, 'equipment-photos');
const documentsDir = path.join(uploadDir, 'documents');
const termsDir = path.join(uploadDir, 'terms');
const ticketAttachmentsDir = path.join(uploadDir, 'ticket-attachments');

[equipmentPhotosDir, documentsDir, termsDir, ticketAttachmentsDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Configuração de armazenamento
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // Determinar pasta baseado no campo do upload
    let uploadPath = uploadDir;
    
    if (file.fieldname === 'equipmentPhoto') {
      uploadPath = equipmentPhotosDir;
    } else if (file.fieldname === 'document' || file.fieldname === 'file') {
      uploadPath = documentsDir;
    } else if (file.fieldname === 'term') {
      uploadPath = termsDir;
    } else if (file.fieldname === 'attachment') {
      uploadPath = ticketAttachmentsDir;
    }
    
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    // Gerar nome único: timestamp_equipmentId_originalname
    const timestamp = Date.now();
    const equipmentId = req.params.id || req.body.equipment_id || 'unknown';
    const ext = path.extname(file.originalname);
    const nameWithoutExt = path.basename(file.originalname, ext);
    const sanitizedName = nameWithoutExt.replace(/[^a-zA-Z0-9]/g, '_');
    
    cb(null, `${timestamp}_${equipmentId}_${sanitizedName}${ext}`);
  }
});

// windows-1252 usa 0x80–0x9F para letras (‡, ƒ, ‰…); alguns caminhos gravam
// o nome com esses caracteres no lugar dos bytes brutos.
const CP1252_TO_BYTE: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88,
  '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93,
  '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};

/**
 * O multer 2 entrega o nome original lido como latin1, então "DECLARAÇÃO.pdf"
 * chega como "DECLARAÃ\u0087Ã\u0083O.pdf". Remonta os bytes e relê como UTF-8.
 * Se o resultado não for UTF-8 válido, o nome já estava certo e volta intacto.
 */
export const repairUtf8Filename = (name: string): string => {
  if (!name || !/[\u0080-￿]/.test(name)) return name;
  const bytes: number[] = [];
  for (const ch of name) {
    const code = ch.codePointAt(0)!;
    if (code <= 0xff) bytes.push(code);
    else if (CP1252_TO_BYTE[ch] !== undefined) bytes.push(CP1252_TO_BYTE[ch]);
    else return name;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return name;
  }
};

// Filtro de tipos de arquivo
const fileFilter = (req: any, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  // Corrige a acentuação antes de tudo: o nome segue para o banco e para o download.
  file.originalname = repairUtf8Filename(file.originalname);

  // Tipos permitidos
  const allowedImageTypes = /jpeg|jpg|png|gif|webp/;
  const allowedDocTypes = /pdf|doc|docx|xls|xlsx|txt/;
  
  const ext = path.extname(file.originalname).toLowerCase().replace('.', '');
  const mimetype = file.mimetype;
  
  // Verificar se é imagem ou documento válido
  const isImage = allowedImageTypes.test(ext) && mimetype.startsWith('image/');
  const isDocument = allowedDocTypes.test(ext);
  
  if (isImage || isDocument) {
    cb(null, true);
  } else {
    cb(new Error('Tipo de arquivo não permitido. Use: imagens (jpg, png, gif, webp) ou documentos (pdf, doc, xls, txt)'));
  }
};

// Configuração do multer
export const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max
  }
});

// Middleware para foto única de equipamento
export const uploadEquipmentPhoto = upload.single('equipmentPhoto');

// Middleware para documento
export const uploadDocument = upload.single('document');

// Middleware para anexo de ticket
export const uploadTicketAttachment = upload.single('attachment');

// Helper para deletar arquivo
export const deleteFile = (filePath: string): boolean => {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
    return false;
  } catch (error) {
    console.error('Error deleting file:', error);
    return false;
  }
};

// Helper para obter URL pública do arquivo
const normalizeBaseUrl = (value: string): string => value.replace(/\/+$/, '');

const getRequestBaseUrl = (req?: Request): string => {
  const configuredBaseUrl = process.env.API_URL || process.env.BACKEND_URL;
  if (configuredBaseUrl) {
    return normalizeBaseUrl(configuredBaseUrl);
  }

  if (req) {
    const forwardedProto = Array.isArray(req.headers['x-forwarded-proto'])
      ? req.headers['x-forwarded-proto'][0]
      : req.headers['x-forwarded-proto'];
    const forwardedHost = Array.isArray(req.headers['x-forwarded-host'])
      ? req.headers['x-forwarded-host'][0]
      : req.headers['x-forwarded-host'];
    const protocol = (forwardedProto || req.protocol || 'http').split(',')[0].trim();
    const host = (forwardedHost || req.get('host') || '').split(',')[0].trim();

    if (host) {
      return `${protocol}://${host}`;
    }
  }

  return 'http://localhost:3001';
};

export const getFileUrl = (
  filename: string,
  type: 'photo' | 'document' | 'term',
  baseUrl?: string
): string => {
  const resolvedBaseUrl = normalizeBaseUrl(baseUrl || getRequestBaseUrl());
  const typePath = type === 'photo' ? 'equipment-photos' : type === 'document' ? 'documents' : 'terms';
  return `${resolvedBaseUrl}/uploads/${typePath}/${filename}`;
};
