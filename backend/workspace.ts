import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { getAuthContext } from './auth.js';
import { Workspace } from './models.js';

export class DatabaseUnavailableError extends Error {
  constructor() {
    super('Database unavailable. Try again shortly.');
  }
}

/**
 * Loads the workspace of the signed-in user making the current request.
 * Throws outside an authenticated request: there is no shared fallback.
 */
export async function getCurrentUserWorkspace() {
  const { workspaceId, userId } = getAuthContext();

  if (mongoose.connection.readyState !== 1) {
    throw new DatabaseUnavailableError();
  }

  let workspace = await Workspace.findOne({ id: workspaceId });
  if (!workspace) {
    workspace = await Workspace.create({
      id: workspaceId,
      ownerUserId: userId,
      modules: [],
      tasks: [],
      events: [],
      readNotificationIds: [],
      globalChat: { id: uuidv4(), messages: [] },
    });
  }
  return workspace;
}

// ---------------------------------------------------------------------------
// Input sanitizers: copy only known fields, never `id`, `_id` or timestamps.
// ---------------------------------------------------------------------------

const MODULE_COLORS = ['blue', 'amber', 'emerald', 'purple', 'rose'];
const EVENT_COLORS = ['blue', 'amber', 'purple', 'emerald', 'rose'];

function str(value: unknown, max = 500) {
  return typeof value === 'string' ? value.slice(0, max) : undefined;
}

/** A chat message as stored: no attachment payloads (they can be megabytes of base64). */
export function sanitizeChatMessage(raw: any) {
  if (!raw || typeof raw !== 'object') return null;
  const role = raw.role === 'user' || raw.role === 'model' ? raw.role : null;
  const text = typeof raw.text === 'string' ? raw.text : '';
  if (!role) return null;
  const attachmentNames = Array.isArray(raw.attachments)
    ? raw.attachments.map((a: any) => str(a?.name, 200)).filter(Boolean)
    : [];
  const suffix = attachmentNames.length > 0 ? `\n\n[Attached: ${attachmentNames.join(', ')}]` : '';
  const body = (text + suffix).trim();
  return {
    id: str(raw.id, 100) || uuidv4(),
    role,
    text: body || '(attachment)',
    timestamp: raw.timestamp ? new Date(raw.timestamp) : new Date(),
  };
}

function sanitizeChatSessions(raw: unknown) {
  if (!Array.isArray(raw)) return undefined;
  return raw.slice(0, 200).map((session: any) => ({
    id: str(session?.id, 100) || uuidv4(),
    title: str(session?.title, 200) || 'Chat',
    history: Array.isArray(session?.history)
      ? session.history.map(sanitizeChatMessage).filter(Boolean)
      : [],
    createdAt: session?.createdAt ? new Date(session.createdAt) : new Date(),
    updatedAt: session?.updatedAt ? new Date(session.updatedAt) : new Date(),
  }));
}

function sanitizeFiles(raw: unknown) {
  if (!Array.isArray(raw)) return undefined;
  return raw.map((file: any) => ({
    id: str(file?.id, 100) || uuidv4(),
    name: str(file?.name, 300) || 'file',
    size: typeof file?.size === 'number' && file.size >= 0 ? file.size : 0,
    geminiFileUri: str(file?.geminiFileUri, 500),
    extractedText: typeof file?.extractedText === 'string' ? file.extractedText : '',
    uploadedAt: file?.uploadedAt ? new Date(file.uploadedAt) : new Date(),
  }));
}

export function pickModuleUpdates(body: any) {
  const updates: Record<string, unknown> = {};
  if (typeof body?.title === 'string' && body.title.trim()) updates.title = body.title.trim().slice(0, 200);
  if (typeof body?.code === 'string' && body.code.trim()) updates.code = body.code.trim().slice(0, 50);
  if (MODULE_COLORS.includes(body?.color)) updates.color = body.color;
  const files = sanitizeFiles(body?.files);
  if (files) updates.files = files;
  const sessions = sanitizeChatSessions(body?.chatSessions);
  if (sessions) updates.chatSessions = sessions;
  if (Array.isArray(body?.chatHistory)) updates.chatHistory = body.chatHistory.map(sanitizeChatMessage).filter(Boolean);
  return updates;
}

export function pickTaskUpdates(body: any) {
  const updates: Record<string, unknown> = {};
  if (typeof body?.title === 'string' && body.title.trim()) updates.title = body.title.trim().slice(0, 500);
  if (typeof body?.done === 'boolean') updates.done = body.done;
  if ('dueDate' in (body ?? {})) updates.dueDate = str(body.dueDate, 50) || undefined;
  if ('moduleId' in (body ?? {})) updates.moduleId = str(body.moduleId, 100) || undefined;
  return updates;
}

export function pickEventUpdates(body: any) {
  const updates: Record<string, unknown> = {};
  if (typeof body?.title === 'string' && body.title.trim()) updates.title = body.title.trim().slice(0, 500);
  if (typeof body?.startTime === 'string') updates.startTime = body.startTime.slice(0, 50);
  if (typeof body?.endTime === 'string') updates.endTime = body.endTime.slice(0, 50);
  if (EVENT_COLORS.includes(body?.color)) updates.color = body.color;
  if ('description' in (body ?? {})) updates.description = str(body.description, 5000);
  if ('reminderMinutes' in (body ?? {})) {
    updates.reminderMinutes = typeof body.reminderMinutes === 'number' ? body.reminderMinutes : undefined;
  }
  return updates;
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIMETABLE_KINDS = ['lecture', 'lab', 'tutorial'];

/** A full timetable as sent by the client; invalid slots are dropped. */
export function sanitizeTimetableEntries(raw: unknown) {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  return raw.slice(0, 300).flatMap((entry: any) => {
    const id = str(entry?.id, 100);
    const moduleId = str(entry?.moduleId, 100);
    const dayOfWeek = Number(entry?.dayOfWeek);
    const startTime = str(entry?.startTime, 5);
    const endTime = str(entry?.endTime, 5);
    if (!id || seen.has(id) || !moduleId) return [];
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) return [];
    if (!startTime || !endTime || !TIME_RE.test(startTime) || !TIME_RE.test(endTime) || endTime <= startTime) return [];
    seen.add(id);
    const reminder = Number(entry?.reminderMinutes);
    return [{
      id,
      moduleId,
      kind: TIMETABLE_KINDS.includes(entry?.kind) ? entry.kind : 'lecture',
      dayOfWeek,
      startTime,
      endTime,
      reminderMinutes: Number.isFinite(reminder) && reminder >= -1 ? Math.min(reminder, 10080) : -1,
      room: str(entry?.room, 100),
    }];
  });
}

export { MODULE_COLORS, EVENT_COLORS };
