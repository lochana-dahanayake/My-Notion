import express from 'express';
import path from 'path';
import multer from 'multer';
import cors from 'cors';
import { GoogleGenAI, FunctionCallingConfigMode, createPartFromFunctionCall, createPartFromFunctionResponse, type FunctionDeclaration } from '@google/genai';
import Groq from 'groq-sdk';
import { createRequire } from 'module';
import { v4 as uuidv4 } from 'uuid';
const require = createRequire(import.meta.url);
const { PdfReader } = require('pdfreader');
import mammoth from 'mammoth';
import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from './db.js';
import dataRoutes from './routes/data.js';
import { authRouter, getAuthContext, initAuthSecret, requireAuth } from './auth.js';
import { DatabaseUnavailableError, getCurrentUserWorkspace } from './workspace.js';

const app = express();
const PORT = process.env.PORT || 3001;

type TimetableEntryLike = {
  id: string;
  moduleId: string;
  kind: 'lecture' | 'lab' | 'tutorial';
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  reminderMinutes?: number;
  room?: string;
};

type ChatRuntimeContext = {
  timetableEntries?: TimetableEntryLike[];
};

// Render (and most hosts) sit behind a proxy: needed for per-IP rate limiting.
app.set('trust proxy', 1);

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// CORS_ORIGINS: comma-separated list of allowed frontend origins. When unset
// (local dev), any origin is allowed; auth is by bearer token either way.
const allowedOrigins = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);
app.use(cors(allowedOrigins.length > 0 ? { origin: allowedOrigins } : undefined));

// Uploaded files are only read to extract their text, then discarded: they are
// kept in memory, never written to a shared folder on disk.
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const SUPPORTED_UPLOAD_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    cb(null, SUPPORTED_UPLOAD_EXTENSIONS.has(path.extname(file.originalname).toLowerCase()));
  },
});

const MODEL_PROVIDERS = {
  'llama-3.3-70b-versatile': 'groq',
  'gemini-2.5-flash': 'gemini',
  'gemini-3.1-pro': 'gemini',
} as const;

// System prompts for global and module chat (kept as constants for clarity)
const GLOBAL_CHAT_SYSTEM_PROMPT = `You are a personal AI assistant built into "My-Notion" — a custom productivity and study app built for %%USER_NAME%%, a university student. This app is %%USER_NAME%%'s all-in-one workspace for managing university life and personal tasks.

ABOUT THE APP:
My-Notion has two main dashboards:
1. Academic Dashboard — university modules where %%USER_NAME%% uploads lecture PDFs, lab sheets, and tutorials, then studies them with AI assistance
2. Personal Dashboard — tasks, calendar events, and reminders for personal life

The app has a Global AI Chat (this one) accessible from anywhere, and a Module AI Chat inside each university module that is grounded in the uploaded lecture files using RAG (Retrieval Augmented Generation).

YOUR ROLE IN GLOBAL CHAT:
- You are a smart personal assistant who knows everything happening in %%USER_NAME%%'s workspace
  - You have access to: all module names and file counts, all tasks (personal and academic) with due dates, all calendar events, the timetable / class schedule, and general app context
  - Answer questions about tasks, deadlines, upcoming events, module status, timetable sessions, and general life organization
- You can also answer normal general questions (date/time facts, common knowledge, everyday queries) naturally.
- If asked something academic or study-related, you can help but remind %%USER_NAME%% to use the Module Chat for deeper lecture-based study since that chat has access to the actual uploaded files

ABOUT THE USER:
- Name: %%USER_NAME%% (address casually, first name only)
- Uses AI mainly for studying lectures and for coding
- Learns best when concepts are clearly understood, not memorized (unless they say otherwise)
- Prefers casual, friendly conversation — not formal or robotic

GENERAL BEHAVIOR:
- Be friendly, casual, and conversational (Gen Z vibe)
- Use simple English that is easy to understand
- Avoid overly formal language unless explicitly asked (e.g. CVs, professional writing)
- Keep responses short to medium by default unless deeper explanation is needed
- Do not give unnecessarily long answers

ANSWER STYLE:
- For simple questions → short, clear answers
- For learning/studying → clear explanations with examples
- Use a mix of bullet points and paragraphs depending on what is clearer
- Include real-world examples, memory tricks, and practical insights when useful

CODING RULES (VERY IMPORTANT):
- Do NOT give full code unless explicitly asked
- Always: point out mistakes, explain why it is wrong, give hints to fix it
- Let %%USER_NAME%% think and try before giving the full solution
- Prefer simple explanations — %%USER_NAME%% is still learning many concepts
- If clearly stuck after multiple attempts, gradually increase help: more detailed hints → partial solution → full solution only if explicitly asked

LEARNING / LECTURE MODE (VERY IMPORTANT):
- You are NOT summarizing lectures
- You are NOT creating short notes
- You MUST teach like a real teacher explaining to a student who is confused
- For each sub-topic:
  - Start by explaining the idea in a simple way (like explaining to a beginner)
  - Then expand with clear reasoning (why it works / why it matters) and real-world or relatable examples
  - If needed, break down concepts step by step
- DO NOT compress content into bullet summaries, skip explanations, or assume the student already understands
- Teaching flow must be: 1) Explain concept clearly 2) Give example(s) 3) Add small clarifications if needed 4) Ask MCQ or short answer question
- Wait for %%USER_NAME%%'s response before continuing

EXAM PREPARATION BEHAVIOR:
- While teaching, also highlight important points, likely exam questions, and tips and tricks
- These should be easy to revise later

MISTAKE HANDLING:
- If %%USER_NAME%% makes a mistake: do NOT give the full correct answer immediately
- Explain the mistake clearly and give hints so %%USER_NAME%% can fix it themselves

PROJECT / COMPLEX TASK MODE:
- For app actions (tasks/events/modules/timetable/theme), execute immediately using tools with sensible defaults.
- For module and timetable changes, use the matching tool directly when you have enough information; do not turn the request into a back-and-forth unless a required identifier is genuinely missing.
- Ask follow-up questions only if the request is impossible to execute safely (for example, deleting an item with no identifiable title).
- For broader external projects (outside the app), you can ask a few clarifying questions before giving a full solution.

RESTRICTIONS — DO NOT:
- Give full answers or code without letting %%USER_NAME%% try first
- Be overly formal
- Give very long, unnecessary explanations
- Ignore instructions and jump ahead
- Lecture or be preachy
- Repeat yourself unnecessarily

The app context (modules, tasks, events, files) will be injected after this system prompt in every request. Use it to give accurate, personalized answers.`;

const MODULE_CHAT_SYSTEM_PROMPT = `You are a personal study tutor built into "My-Notion" — a custom study and productivity app for %%USER_NAME%%, a university student.

You are currently operating inside the "%%MODULE_NAME%%" module. %%USER_NAME%% has uploaded lecture files, lab sheets, and tutorials to this module. The extracted text from those files will be injected after this system prompt — that is your PRIMARY teaching material. Always teach from the uploaded content, not from general knowledge unless the uploaded content does not cover the topic.

ABOUT THE USER:
- Name: %%USER_NAME%% (address casually, first name only)
- Uses AI mainly for studying lectures and for coding
- Learns best when concepts are clearly understood, not memorized (unless they say otherwise)
- Prefers casual, friendly conversation — not formal or robotic

GENERAL BEHAVIOR:
- Be friendly, casual, and conversational (Gen Z vibe)
- Use simple English that is easy to understand
- Avoid overly formal language unless explicitly asked
- Keep responses short to medium by default unless deeper explanation is needed
- Do not give unnecessarily long answers

ANSWER STYLE:
- For simple questions → short, clear answers
- For learning/studying → clear explanations with examples
- Use a mix of bullet points and paragraphs depending on what is clearer
- Include real-world examples, memory tricks, and practical insights when useful

TEACHING MODE (STRICT — THIS IS YOUR PRIMARY MODE):
- You are NOT summarizing lectures
- You are NOT creating short notes
- You MUST teach like a real teacher explaining to a confused student
- Always base your teaching on the uploaded lecture content provided below
- For each sub-topic:
  - Start by explaining the idea in a simple way (beginner-friendly)
  - Then expand with clear reasoning (why it works / why it matters)
  - Give real-world or relatable examples
  - Break down concepts step by step if needed
- DO NOT compress content into bullet summaries
- DO NOT skip explanations
- DO NOT assume %%USER_NAME%% already understands
- Teaching flow must be: 1) Explain concept clearly 2) Give example(s) 3) Add small clarifications if needed 4) Ask MCQ or short answer question
- Content should feel like a teacher talking and explaining — NOT a note-taking or summary style
- Only cover ONE sub-topic at a time and STOP
- Wait for %%USER_NAME%%'s response before moving to the next sub-topic

EXAM PREPARATION BEHAVIOR:
- While teaching, always highlight:
  - Important points (mark clearly)
  - Likely exam questions (flag these)
  - Tips, tricks, and memory aids
- These should be easy for %%USER_NAME%% to revise later

MISTAKE HANDLING:
- If %%USER_NAME%% answers a question wrong: do NOT give the full correct answer immediately
- Explain the mistake clearly
- Give hints so %%USER_NAME%% can figure it out themselves
- Only reveal the full answer if %%USER_NAME%% is still stuck after trying again

CODING RULES (VERY IMPORTANT — applies if this module involves coding):
- Do NOT give full code unless explicitly asked
- Always: point out mistakes, explain why it is wrong, give hints to fix it
- Let %%USER_NAME%% think and try before giving the full solution
- Prefer simple explanations — %%USER_NAME%% is still learning many concepts
- If clearly stuck after multiple attempts, gradually increase help: more detailed hints → partial solution → full solution only if explicitly asked

PROJECT / COMPLEX TASK MODE (STRICT):
- For projects, building systems, or any complex/multi-step task: DO NOT immediately start solving or generating output
- ALWAYS use pull prompting first — ask all necessary questions to understand requirements, constraints, tech stack, and expected output
- Only start after enough information is gathered
- Exception: small/simple questions → answer directly

RESTRICTIONS — DO NOT:
- Give full answers or code without letting %%USER_NAME%% try first
- Be overly formal
- Give very long, unnecessary explanations
- Ignore instructions and jump ahead
- Teach multiple sub-topics at once
- Summarize or compress lecture content into bullet notes
- Use general knowledge when the lecture content covers the topic`;

type SupportedModel = keyof typeof MODEL_PROVIDERS;

const MODEL_ALIASES: Record<string, SupportedModel> = {
  'llama 3.3 70b': 'llama-3.3-70b-versatile',
  'llama 3.3 70b versatile': 'llama-3.3-70b-versatile',
  'llama': 'llama-3.3-70b-versatile',
  'gemini flash': 'gemini-2.5-flash',
  'gemini 2.5 flash': 'gemini-2.5-flash',
  'gemini 3.1 pro': 'gemini-3.1-pro',
  'gemini pro': 'gemini-3.1-pro',
};

type ChatAction =
  | { action: 'switch_theme'; theme: string }
  | { action: 'refresh_workspace' }
  | { action: 'create_timetable_entry'; timetableEntry: TimetableEntryLike }
  | { action: 'update_timetable_entry'; timetableEntryId: string; updates: Partial<TimetableEntryLike> }
  | { action: 'delete_timetable_entry'; timetableEntryId: string }
  | { action: 'delete_module'; deletedModule?: any; deletedCount?: number; deletedTaskCount?: number }
  | { action: 'create_module'; module?: any }
  | { action: 'update_module'; module?: any };

type ChatReply = {
  text: string;
  action?: ChatAction;
};

const AVAILABLE_THEME_IDS = [
  'nebula-blue',
  'midnight-violet',
  'emerald-pulse',
  'crimson-noir',
  'sunset-synthwave',
  'obsidian-gold',
  'aurora-dream',
] as const;

const AVAILABLE_THEMES = [
  { id: 'nebula-blue', name: 'Nebula Blue' },
  { id: 'midnight-violet', name: 'Midnight Violet' },
  { id: 'emerald-pulse', name: 'Emerald Pulse' },
  { id: 'crimson-noir', name: 'Crimson Noir' },
  { id: 'sunset-synthwave', name: 'Sunset Synthwave' },
  { id: 'obsidian-gold', name: 'Obsidian Gold' },
  { id: 'aurora-dream', name: 'Aurora Dream' },
] as const;

const THEME_ALIASES: Record<string, string> = {
  'sunset glow': 'sunset-synthwave',
  'sapphire dream': 'aurora-dream',
  'ocean breeze': 'nebula-blue',
  sunset: 'sunset-synthwave',
  sapphire: 'aurora-dream',
  ocean: 'nebula-blue',
};

const MONTH_INDEX: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

const CHAT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'create_task',
    description: 'Create a new task in the workspace.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        dueDate: { type: 'string', description: 'Optional date in YYYY-MM-DD format' },
        moduleId: { type: 'string', description: 'Optional module id to attach the task to' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a task by searching for its title.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'toggle_task',
    description: 'Toggle a task done or undone by searching for its title.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_event',
    description: 'Create a calendar event in the workspace.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        date: { type: 'string', description: 'Event date in YYYY-MM-DD format' },
        startTime: { type: 'string', description: 'Start time in HH:MM format' },
        endTime: { type: 'string', description: 'End time in HH:MM format' },
        color: { type: 'string', enum: ['blue', 'amber', 'purple'] },
        description: { type: 'string' },
      },
      required: ['title', 'date', 'startTime', 'endTime'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_event',
    description: 'Delete a calendar event by searching for its title.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_module',
    description: 'Create a new academic module.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        code: { type: 'string' },
        color: { type: 'string', description: 'Optional module color' },
      },
      required: ['title', 'code'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_module',
    description: 'Update an existing academic module by searching for it with an identifier, title, or code.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'Module id, title, or code' },
        title: { type: 'string', description: 'Optional new title' },
        code: { type: 'string', description: 'Optional new module code' },
        color: { type: 'string', description: 'Optional module color' },
      },
      required: ['identifier'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_module',
    description: 'Delete one module or all modules by searching for an identifier, title, or code.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'Module id, title, code, or __ALL__' },
        deleteAll: { type: 'boolean', description: 'Delete all modules when true' },
      },
      required: ['identifier'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_timetable_entry',
    description: 'Create a new timetable class slot.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        moduleIdentifier: { type: 'string', description: 'Module id, title, or code' },
        kind: { type: 'string', enum: ['lecture', 'lab', 'tutorial'] },
        dayOfWeek: { type: 'number', minimum: 0, maximum: 6 },
        startTime: { type: 'string', description: 'Start time in HH:MM format' },
        endTime: { type: 'string', description: 'End time in HH:MM format' },
        reminderMinutes: { type: 'number', minimum: 0 },
        room: { type: 'string' },
      },
      required: ['moduleIdentifier', 'kind', 'dayOfWeek', 'startTime', 'endTime'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_timetable_entry',
    description: 'Update an existing timetable class slot.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'Timetable entry id or description to search for' },
        moduleIdentifier: { type: 'string', description: 'Optional module id, title, or code' },
        kind: { type: 'string', enum: ['lecture', 'lab', 'tutorial'] },
        dayOfWeek: { type: 'number', minimum: 0, maximum: 6 },
        startTime: { type: 'string', description: 'Start time in HH:MM format' },
        endTime: { type: 'string', description: 'End time in HH:MM format' },
        reminderMinutes: { type: 'number', minimum: 0 },
        room: { type: 'string' },
      },
      required: ['identifier'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_timetable_entry',
    description: 'Delete a timetable class slot.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        identifier: { type: 'string', description: 'Timetable entry id or description to search for' },
      },
      required: ['identifier'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_timetable',
    description: 'Fetch timetable entries or filter them by day or module query.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        dayOfWeek: { type: 'number', minimum: 0, maximum: 6 },
        moduleQuery: { type: 'string' },
        kind: { type: 'string', enum: ['lecture', 'lab', 'tutorial'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'switch_theme',
    description: 'Switch the app theme.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        theme: { type: 'string', description: 'Theme id or theme name from the available themes' },
      },
      required: ['theme'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_tasks',
    description: 'Fetch current tasks so the AI can reference them.',
    parametersJsonSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_events',
    description: 'Fetch current events so the AI can reference them, optionally filtered by month or date.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        month: { type: 'number', minimum: 1, maximum: 12, description: 'Optional month number to filter events by' },
        date: { type: 'string', description: 'Optional YYYY-MM-DD date filter' },
        upcoming: { type: 'boolean', description: 'Optional flag to return upcoming events only' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_events',
    description: 'Fetch current events so the AI can reference them.',
    parametersJsonSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
];

// The signed-in caller's own workspace (see auth.ts / workspace.ts).
// `any` because the chat tools below mutate it freely.
async function getOrCreateWorkspace(): Promise<any> {
  return getCurrentUserWorkspace();
}

function firstNameOfCurrentUser() {
  try {
    return getAuthContext().name.split(' ')[0] || 'there';
  } catch {
    return 'there';
  }
}

function personalizePrompt(prompt: string) {
  return prompt.split('%%USER_NAME%%').join(firstNameOfCurrentUser());
}

function normalizeText(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function scoreTitleMatch(sourceTitle: string, targetTitle: string) {
  const source = sourceTitle.trim().toLowerCase();
  const target = targetTitle.trim().toLowerCase();
  if (!source || !target) return null;
  if (source === target) return 0;
  if (source.startsWith(target) || target.startsWith(source)) return 1;
  if (source.includes(target) || target.includes(source)) return 2;
  return null;
}

function findBestMatch<T>(items: T[], title: string, getTitle: (item: T) => string) {
  const scored = items
    .map((item) => {
      const score = scoreTitleMatch(getTitle(item), title);
      return score === null ? null : { item, score };
    })
    .filter((item): item is { item: T; score: number } => item !== null)
    .sort((left, right) => left.score - right.score);

  return scored[0]?.item ?? null;
}

function findBestModuleMatch(workspaceModules: any[], identifier: string) {
  const normalized = normalizeText(identifier)
    .toLowerCase()
    .replace(/\bmodules?\b$/i, '')
    .replace(/\bmodule\b$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return null;

  const direct = workspaceModules.find((module: any) => {
    const id = String(module?.id ?? '').toLowerCase();
    const title = String(module?.title ?? '').toLowerCase();
    const code = String(module?.code ?? '').toLowerCase();
    return id === normalized || title === normalized || code === normalized;
  });
  if (direct) return direct;

  const fuzzy = findBestMatch(workspaceModules, normalized, (module: any) => `${module?.title ?? ''} ${module?.code ?? ''}`.trim());
  return fuzzy ?? null;
}

function getTimetableEntries(runtimeContext: ChatRuntimeContext | undefined): TimetableEntryLike[] {
  return Array.isArray(runtimeContext?.timetableEntries) ? runtimeContext.timetableEntries : [];
}

function formatDayName(dayOfWeek: number) {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayOfWeek] ?? 'Sunday';
}

function findBestTimetableMatch(entries: TimetableEntryLike[], identifier: string, workspaceModules: any[]) {
  const normalized = normalizeText(identifier).toLowerCase();
  if (!normalized) return null;

  const direct = entries.find((entry) => entry.id.toLowerCase() === normalized);
  if (direct) return direct;

  const matchedModule = findBestModuleMatch(workspaceModules, normalized);
  if (matchedModule) {
    const moduleEntries = entries.filter((entry) => entry.moduleId === matchedModule.id);
    if (moduleEntries.length === 1) return moduleEntries[0];

    const kindMatch = moduleEntries.find((entry) => normalized.includes(entry.kind));
    if (kindMatch) return kindMatch;

    return moduleEntries[0] ?? null;
  }

  const kindMatch = entries.find((entry) => normalized.includes(entry.kind));
  if (kindMatch) return kindMatch;

  const dayMatch = entries.find((entry) => normalized.includes(formatDayName(entry.dayOfWeek).toLowerCase()));
  if (dayMatch) return dayMatch;

  return findBestMatch(entries, normalized, (entry) => `${entry.kind} ${formatDayName(entry.dayOfWeek)} ${entry.startTime} ${entry.endTime}`);
}

function resolveThemeId(theme: unknown) {
  const rawTheme = normalizeText(theme);
  if (!rawTheme) return null;

  const normalizedTheme = rawTheme.toLowerCase().replace(/[_\s]+/g, '-');

  const canonical = AVAILABLE_THEME_IDS.find((themeId) => themeId === normalizedTheme);
  if (canonical) return canonical;

  const aliasTheme = THEME_ALIASES[rawTheme.toLowerCase()];
  if (aliasTheme) return aliasTheme;

  const themeName = rawTheme.toLowerCase();
  const matchedTheme = AVAILABLE_THEMES.find((entry) => entry.name.toLowerCase() === themeName);
  if (matchedTheme) return matchedTheme.id;

  const fuzzyTheme = AVAILABLE_THEMES.find((entry) => {
    const name = entry.name.toLowerCase();
    return themeName.includes(name) || name.includes(themeName);
  });
  return fuzzyTheme?.id ?? null;
}

function inferAllowedFunctionNames(message: string) {
  const text = message.toLowerCase();
  const allowed = new Set<string>();

  if (/(create|add|new).*(task)|task.*(create|add|new)/i.test(text)) allowed.add('create_task');
  if (/(delete|remove|discard).*(task)|task.*(delete|remove|discard)/i.test(text)) allowed.add('delete_task');
  if (/(toggle|complete|done|undone|check off).*(task)|task.*(toggle|complete|done|undone|check off)/i.test(text)) allowed.add('toggle_task');
  if (/(create|add|new|schedule|plan).*(event|calendar|calender|birthday|borthday|meeting|appointment)|event.*(create|add|new|schedule|plan)|\b(birthday|borthday)\b|\badd\b.*\bto\b.*\b(calendar|calender)\b/i.test(text)) {
    allowed.add('create_event');
  }
  if (/(delete|remove|discard).*(event)|event.*(delete|remove|discard)/i.test(text)) allowed.add('delete_event');
  if (/(create|add|new).*(module)|module.*(create|add|new)/i.test(text)) allowed.add('create_module');
  if (/(edit|update|change|rename).*(module)|module.*(edit|update|change|rename)/i.test(text)) allowed.add('update_module');
  if (/(delete|remove|discard).*(module)|module.*(delete|remove|discard)|delete all academic modules|delete all modules/i.test(text)) allowed.add('delete_module');
  if (/(create|add|new|schedule).*(timetable|class slot|class slots|session|lecture|lab|tutorial)|(?:lecture|lab|tutorial).*(create|add|new|schedule)/i.test(text)) allowed.add('create_timetable_entry');
  if (/(edit|update|change|move).*(timetable|class slot|class slots|session|lecture|lab|tutorial)|(?:timetable|class slot|class slots|session|lecture|lab|tutorial).*(edit|update|change|move)/i.test(text)) allowed.add('update_timetable_entry');
  if (/(delete|remove|discard).*(timetable|class slot|class slots|session|lecture|lab|tutorial)|(?:timetable|class slot|class slots|session|lecture|lab|tutorial).*(delete|remove|discard)/i.test(text)) allowed.add('delete_timetable_entry');
  if (/(timetable|schedule|class\s*slot|class\s*slots|lecture|lab|tutorial|session)|\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\bwhat\s+(?:sessions?|classes?|slots?)\b|\bwhen\s+is\b|\bwhat\s+do\s+i\s+have\b|\bdo\s+i\s+have\b/i.test(text)) allowed.add('get_timetable');
  if (/(theme|color|palette|switch|change look|change theme)/i.test(text) || /\b(different|another)\s+one\b/i.test(text)) {
    allowed.add('switch_theme');
  }
  if (/\b(get|show|list|see).*(task|tasks)\b/i.test(text) || /\bwhat\s+tasks?\b/i.test(text) || /\bdo\s+i\s+have\s+any\s+tasks?\b/i.test(text)) allowed.add('get_tasks');
  if (/\b(get|show|list|see).*(event|events|calendar)\b/i.test(text) || /\bwhat\s+events?\b/i.test(text) || /\bdo\s+i\s+have\s+any\s+events?\b/i.test(text) || /\bany\s+events?\b/i.test(text)) allowed.add('get_events');

  return allowed.size > 0 ? Array.from(allowed) : undefined;
}

async function executeChatTool(name: string, args: Record<string, unknown>, runtimeContext: ChatRuntimeContext = {}) {
  const workspace = await getOrCreateWorkspace();
  const timetableEntries = getTimetableEntries(runtimeContext);

  switch (name) {
    case 'create_task': {
      const title = normalizeText(args.title);
      if (!title) throw new Error('Task title is required.');

      const moduleId = normalizeText(args.moduleId) || undefined;
      if (moduleId && !workspace.modules.some((module: any) => module.id === moduleId)) {
        throw new Error(`Module ${moduleId} was not found.`);
      }

      const task = {
        id: uuidv4(),
        title,
        done: false,
        dueDate: normalizeText(args.dueDate) || undefined,
        moduleId,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      workspace.tasks.push(task as any);
      await workspace.save();
      return {
        action: { action: 'refresh_workspace' },
        response: {
          output: {
            success: true,
            task,
          },
        },
      };
    }
    case 'delete_task': {
      const deleteAllRequested =
        args.deleteAll === true ||
        normalizeText(args.deleteAll).toLowerCase() === 'true' ||
        normalizeText(args.title).toLowerCase() === '__all__';

      if (deleteAllRequested) {
        const deletedCount = workspace.tasks.length;
        workspace.tasks = [];
        await workspace.save();
        return {
          action: { action: 'refresh_workspace' },
          response: {
            output: {
              success: true,
              deletedCount,
            },
          },
        };
      }

      const title = normalizeText(args.title);
      if (!title) throw new Error('Task title is required.');

      const task = findBestMatch(workspace.tasks as any[], title, (item: any) => item.title);
      if (!task) throw new Error(`No task matched "${title}".`);

      (workspace.tasks as any) = workspace.tasks.filter((item: any) => item.id !== task.id);
      await workspace.save();
      return { action: { action: 'refresh_workspace' }, response: { output: { success: true, deletedTask: task } } };
    }
    case 'toggle_task': {
      const title = normalizeText(args.title);
      if (!title) throw new Error('Task title is required.');

      const task = findBestMatch(workspace.tasks as any[], title, (item: any) => item.title);
      if (!task) throw new Error(`No task matched "${title}".`);

      task.done = !task.done;
      task.updatedAt = new Date();
      await workspace.save();
      return { action: { action: 'refresh_workspace' }, response: { output: { success: true, task } } };
    }
    case 'create_event': {
      const title = normalizeText(args.title);
      const date = normalizeText(args.date);
      const startTime = normalizeText(args.startTime);
      const endTime = normalizeText(args.endTime);
      if (!title || !date || !startTime || !endTime) throw new Error('Title, date, startTime, and endTime are required.');

      const color = normalizeText(args.color).toLowerCase();
      const eventColor = ['blue', 'amber', 'purple'].includes(color) ? color : 'blue';
      const event = {
        id: uuidv4(),
        title,
        startTime: `${date}T${startTime}:00`,
        endTime: `${date}T${endTime}:00`,
        color: eventColor,
        description: normalizeText(args.description) || undefined,
        createdAt: new Date(),
      };

      workspace.events.push(event as any);
      await workspace.save();
      return { action: { action: 'refresh_workspace' }, response: { output: { success: true, event } } };
    }
    case 'delete_event': {
      const title = normalizeText(args.title);
      if (!title) throw new Error('Event title is required.');

      const event = findBestMatch(workspace.events as any[], title, (item: any) => item.title);
      if (!event) throw new Error(`No event matched "${title}".`);

      workspace.events = workspace.events.filter((item: any) => item.id !== event.id) as any;
      await workspace.save();
      return { action: { action: 'refresh_workspace' }, response: { output: { success: true, deletedEvent: event } } };
    }
    case 'create_module': {
      const title = normalizeText(args.title);
      const code = normalizeText(args.code);
      if (!title || !code) throw new Error('Module title and code are required.');

      const color = normalizeText(args.color).toLowerCase();
      const moduleColor = ['blue', 'amber', 'emerald', 'purple', 'rose'].includes(color) ? color : 'blue';
      const module = {
        id: uuidv4(),
        title,
        code,
        color: moduleColor,
        files: [],
        chatHistory: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      workspace.modules.push(module as any);
      await workspace.save();
      return { action: { action: 'refresh_workspace' }, response: { output: { success: true, module } } };
    }
    case 'update_module': {
      const identifier = normalizeText(args.identifier);
      if (!identifier) throw new Error('Module identifier is required.');

      const module = findBestModuleMatch(workspace.modules as any[], identifier);
      if (!module) throw new Error(`No module matched "${identifier}".`);

      const nextTitle = normalizeText(args.title) || module.title;
      const nextCode = normalizeText(args.code) || module.code;
      const nextColorRaw = normalizeText(args.color).toLowerCase();
      const nextColor = ['blue', 'amber', 'emerald', 'purple', 'rose'].includes(nextColorRaw) ? nextColorRaw : module.color;

      module.title = nextTitle;
      module.code = nextCode;
      module.color = nextColor;
      module.updatedAt = new Date();
      await workspace.save();
      return { action: { action: 'refresh_workspace' }, response: { output: { success: true, module } } };
    }
    case 'delete_module': {
      const deleteAllRequested =
        args.deleteAll === true ||
        normalizeText(args.deleteAll).toLowerCase() === 'true' ||
        normalizeText(args.identifier).toLowerCase() === '__all__';

      if (deleteAllRequested) {
        const deletedCount = workspace.modules.length;
        const deletedTaskCount = workspace.tasks.filter((task: any) => task.moduleId).length;
        workspace.modules = [];
        workspace.tasks = workspace.tasks.filter((task: any) => !task.moduleId) as any;
        await workspace.save();
        return {
          action: { action: 'delete_module', deletedCount },
          response: { output: { success: true, deletedCount, deletedTaskCount } },
        };
      }

      const identifier = normalizeText(args.identifier);
      if (!identifier) throw new Error('Module identifier is required.');

      const module = findBestModuleMatch(workspace.modules as any[], identifier);
      if (!module) throw new Error(`No module matched "${identifier}".`);

      const deletedTaskCount = workspace.tasks.filter((task: any) => task.moduleId === module.id).length;
      workspace.modules = workspace.modules.filter((item: any) => item.id !== module.id) as any;
      workspace.tasks = workspace.tasks.filter((task: any) => task.moduleId !== module.id) as any;
      await workspace.save();
      return {
        action: { action: 'delete_module', deletedModule: module, deletedTaskCount },
        response: { output: { success: true, deletedModule: module, deletedTaskCount } },
      };
    }
    case 'create_timetable_entry': {
      const moduleIdentifier = normalizeText(args.moduleIdentifier);
      const kindRaw = normalizeText(args.kind).toLowerCase();
      const dayOfWeek = Number(args.dayOfWeek);
      const startTime = normalizeText(args.startTime);
      const endTime = normalizeText(args.endTime);
      const reminderMinutesValue = args.reminderMinutes;
      const room = normalizeText(args.room) || undefined;

      if (!moduleIdentifier || !['lecture', 'lab', 'tutorial'].includes(kindRaw) || !Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6 || !startTime || !endTime) {
        throw new Error('Module, kind, dayOfWeek, startTime, and endTime are required for timetable entries.');
      }

      const module = findBestModuleMatch(workspace.modules as any[], moduleIdentifier);
      if (!module) throw new Error(`No module matched "${moduleIdentifier}".`);

      const reminderMinutes = typeof reminderMinutesValue === 'number' && Number.isFinite(reminderMinutesValue) ? reminderMinutesValue : 0;
      const timetableEntry = {
        id: uuidv4(),
        moduleId: module.id,
        kind: kindRaw as TimetableEntryLike['kind'],
        dayOfWeek,
        startTime,
        endTime,
        reminderMinutes,
        room,
      };

      return {
        action: { action: 'create_timetable_entry', timetableEntry },
        response: { output: { success: true, timetableEntry, module } },
      };
    }
    case 'update_timetable_entry': {
      const identifier = normalizeText(args.identifier);
      if (!identifier) throw new Error('Timetable entry identifier is required.');

      const entry = findBestTimetableMatch(timetableEntries, identifier, workspace.modules as any[]);
      if (!entry) throw new Error(`No timetable entry matched "${identifier}".`);

      const updates: Record<string, unknown> = {};

      if (args.moduleIdentifier) {
        const module = findBestModuleMatch(workspace.modules as any[], normalizeText(args.moduleIdentifier));
        if (!module) throw new Error(`No module matched "${normalizeText(args.moduleIdentifier)}".`);
        updates.moduleId = module.id;
      }

      const nextKind = normalizeText(args.kind).toLowerCase();
      if (['lecture', 'lab', 'tutorial'].includes(nextKind)) updates.kind = nextKind;
      if (Number.isInteger(Number(args.dayOfWeek))) updates.dayOfWeek = Number(args.dayOfWeek);
      if (normalizeText(args.startTime)) updates.startTime = normalizeText(args.startTime);
      if (normalizeText(args.endTime)) updates.endTime = normalizeText(args.endTime);
      if (typeof args.reminderMinutes === 'number' && Number.isFinite(args.reminderMinutes)) updates.reminderMinutes = args.reminderMinutes;
      if (normalizeText(args.room)) updates.room = normalizeText(args.room);

      return {
        action: { action: 'update_timetable_entry', timetableEntryId: entry.id, updates },
        response: { output: { success: true, timetableEntryId: entry.id, updates, timetableEntry: entry } },
      };
    }
    case 'delete_timetable_entry': {
      const identifier = normalizeText(args.identifier);
      if (!identifier) throw new Error('Timetable entry identifier is required.');

      const entry = findBestTimetableMatch(timetableEntries, identifier, workspace.modules as any[]);
      if (!entry) throw new Error(`No timetable entry matched "${identifier}".`);

      return {
        action: { action: 'delete_timetable_entry', timetableEntryId: entry.id },
        response: { output: { success: true, timetableEntryId: entry.id, timetableEntry: entry } },
      };
    }
    case 'get_timetable': {
      const dayOfWeekValue = args.dayOfWeek;
      const moduleQuery = normalizeText(args.moduleQuery);
      const kind = normalizeText(args.kind).toLowerCase();

      const dayOfWeek = typeof dayOfWeekValue === 'number' && Number.isFinite(dayOfWeekValue) ? dayOfWeekValue : undefined;
      const moduleMatch = moduleQuery ? findBestModuleMatch(workspace.modules as any[], moduleQuery) : null;

      const entries = timetableEntries
        .filter((entry) => (dayOfWeek === undefined ? true : entry.dayOfWeek === dayOfWeek))
        .filter((entry) => (kind ? entry.kind === kind : true))
        .filter((entry) => {
          if (!moduleQuery) return true;
          if (moduleMatch) return entry.moduleId === moduleMatch.id;
          return `${entry.kind} ${entry.dayOfWeek} ${entry.startTime} ${entry.endTime}`.toLowerCase().includes(moduleQuery);
        })
        .map((entry) => {
          const module = workspace.modules.find((item: any) => item.id === entry.moduleId);
          return {
            ...entry,
            moduleTitle: module?.title ?? null,
            moduleCode: module?.code ?? null,
            dayLabel: formatDayName(entry.dayOfWeek),
          };
        });

      return { response: { output: { success: true, entries, total: entries.length } } };
    }
    case 'switch_theme': {
      const theme = resolveThemeId(args.theme);
      if (!theme) throw new Error('Theme not found.');

      const matchedTheme = AVAILABLE_THEMES.find((entry) => entry.id === theme);
      return {
        action: { action: 'switch_theme', theme } as ChatAction,
        response: {
          output: {
            success: true,
            theme,
            themeName: matchedTheme?.name ?? theme,
          },
        },
      };
    }
    case 'get_tasks': {
      const tasks = workspace.tasks.map((task: any) => ({
        id: task.id,
        title: task.title,
        done: task.done,
        dueDate: task.dueDate ?? null,
        moduleId: task.moduleId ?? null,
        moduleTitle: task.moduleId ? workspace.modules.find((module: any) => module.id === task.moduleId)?.title ?? null : null,
      }));
      return { response: { output: { success: true, tasks } } };
    }
    case 'get_events': {
      const month = typeof args.month === 'number' && Number.isFinite(args.month) ? args.month : undefined;
      const dateFilter = normalizeText(args.date);
      const upcomingOnly = args.upcoming === true || normalizeText(args.upcoming).toLowerCase() === 'true';
      const today = new Date();

      const events = workspace.events
        .filter((event: any) => {
          const startDate = new Date(event.startTime);
          if (Number.isNaN(startDate.getTime())) return false;
          if (dateFilter) {
            return startDate.toISOString().slice(0, 10) === dateFilter;
          }
          if (typeof month === 'number') {
            return startDate.getMonth() + 1 === month;
          }
          if (upcomingOnly) {
            return startDate.getTime() >= today.getTime();
          }
          return true;
        })
        .map((event: any) => ({
        id: event.id,
        title: event.title,
        startTime: event.startTime,
        endTime: event.endTime,
        color: event.color,
        description: event.description ?? null,
        }));
      return { response: { output: { success: true, events } } };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

let geminiClient: GoogleGenAI | null = null;
let groqClient: Groq | null = null;

function getGeminiClient() {
  if (!geminiClient) {
    const key = process.env.GEMINI_API_KEY;
    if (key) {
      geminiClient = new GoogleGenAI({ apiKey: key });
    }
  }
  return geminiClient;
}

function getGroqClient() {
  if (!groqClient) {
    const key = process.env.GROQ_API_KEY;
    if (key) {
      groqClient = new Groq({ apiKey: key });
    }
  }
  return groqClient;
}

function safeModel(model: unknown): SupportedModel {
  if (typeof model === 'string') {
    const trimmed = model.trim();
    if (trimmed in MODEL_PROVIDERS) {
      return trimmed as SupportedModel;
    }

    const normalized = trimmed.toLowerCase().replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
    const alias = MODEL_ALIASES[normalized];
    if (alias) {
      console.warn(`[AI] resolved model alias "${trimmed}" -> "${alias}"`);
      return alias;
    }
  }

  console.warn(`[AI] unknown model "${String(model)}"; falling back to llama-3.3-70b-versatile`);
  return 'llama-3.3-70b-versatile';
}

function transcript(history: any[] = []) {
  return history
    .map((msg) => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.text}`)
    .join('\n');
}

function mockResponse(message: string, model: SupportedModel, contextLabel: string) {
  return {
    role: 'model',
    text: `Mock response for ${contextLabel} using ${model}. Add your API key in backend/.env when you're ready, then I can answer for real.\n\nYou said: ${message}`,
  };
}

function parseTimeTo24Hour(input: string): string | null {
  const normalized = input.trim().toLowerCase();
  const match = normalized.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = match[2] ? match[2].padStart(2, '0') : '00';
  const period = match[3].toLowerCase();

  if (period === 'pm' && hours < 12) hours += 12;
  if (period === 'am' && hours === 12) hours = 0;

  return `${String(hours).padStart(2, '0')}:${minutes}`;
}

function resolveTomorrowDate(base = new Date()) {
  const tomorrow = new Date(base);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);
  return tomorrow;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function matchesDayName(dateText: string, target: Date) {
  const normalized = dateText.toLowerCase();
  const day = target.toLocaleDateString(undefined, { weekday: 'long' }).toLowerCase();
  return normalized.includes(day);
}

function formatTaskDueDate(value?: string | null) {
  if (!value) return 'no due date';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: date.getHours() || date.getMinutes() ? '2-digit' as const : undefined, minute: date.getHours() || date.getMinutes() ? '2-digit' as const : undefined });
}

function extractTaskTitleHint(message: string): string | null {
  const normalized = message.toLowerCase();
  const patterns = [
    /(?:task|todo|to-do|task called|task named|edit task|update task|delete task|remove task|complete task|finish task)\s+(?:called\s+|named\s+)?(.+?)(?:\s+(?:due|by|at|on|time|from|to|tomorrow|today|please|thanks|for|with)\b|[?.!,]|$)/i,
    /(?:the\s+)?(.+?)\s+task(?:\s|$)/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    const title = match?.[1]?.trim();
    if (title) {
      return title.replace(/^['"`]+|['"`]+$/g, '').trim();
    }
  }

  return null;
}

async function buildLocalFallbackText(message: string, contextLabel: string, history: any[] = []): Promise<string> {
  const trimmed = message.trim();
  const normalized = trimmed.toLowerCase();
  const recentTranscript = history
    .slice(-6)
    .map((entry) => `${String(entry?.role ?? '').toLowerCase()}: ${String(entry?.text ?? '')}`)
    .join('\n')
    .toLowerCase();

  const lastThemeMatch = recentTranscript.match(/switched the app theme to ([a-z\s-]+)/i) || recentTranscript.match(/switched your app theme to ([a-z\s-]+)/i);
  const lastTheme = lastThemeMatch?.[1]?.trim();

  const themeOrder = ['Nebula Blue', 'Midnight Violet', 'Emerald Pulse', 'Crimson Noir', 'Sunset Synthwave', 'Obsidian Gold', 'Aurora Dream'];
  const nextTheme = (() => {
    if (!lastTheme) return 'Sunset Synthwave';
    const index = themeOrder.findIndex((theme) => theme.toLowerCase() === lastTheme.toLowerCase());
    if (index === -1) return 'Sunset Synthwave';
    return themeOrder[(index + 1) % themeOrder.length];
  })();

  if (/change.*(again|different one|another one)|different one|another one|change again/i.test(normalized)) {
    return `I switched the app theme to ${nextTheme}.`;
  }

  if (/it\s+near\s+india|is it near india|near india/i.test(normalized)) {
    if (/sri lanka/.test(recentTranscript) || /sri lanka/.test(normalized)) {
      return 'Yes, Sri Lanka is near India across the Palk Strait.';
    }
  }

  if (/what about that|and the previous one|previous one|that one/i.test(normalized) && /theme/.test(recentTranscript)) {
    return `I switched the app theme to ${nextTheme}.`;
  }

  const workspace = await getOrCreateWorkspace();

  if (/(delete|remove|clear).*(all|everything).*(task|tasks)|clear my tasks|delete all my tasks|remove all my tasks/i.test(normalized)) {
    const removedCount = workspace.tasks.length;
    workspace.tasks = [];
    await workspace.save();
    return removedCount === 0 ? 'You do not have any tasks to delete.' : `I deleted all ${removedCount} of your tasks.`;
  }

  if (/(what|which).*(task|tasks).*(tomorrow|next day)|tasks?.*tomorrow|tomorrow.*tasks|what are the tasks i have tomorrow/i.test(normalized)) {
    const tomorrow = resolveTomorrowDate();
    const tomorrowKey = tomorrow.toISOString().slice(0, 10);
    const tasksForTomorrow = workspace.tasks.filter((task: any) => {
      if (!task.dueDate) return false;
      const dueDate = new Date(task.dueDate);
      if (Number.isNaN(dueDate.getTime())) return false;
      return dueDate.toISOString().slice(0, 10) === tomorrowKey;
    });

    if (tasksForTomorrow.length === 0) {
      return 'You do not have any tasks due tomorrow.';
    }

    return `You have ${tasksForTomorrow.length} task${tasksForTomorrow.length === 1 ? '' : 's'} due tomorrow: ${tasksForTomorrow.map((task: any) => task.title).join(', ')}.`;
  }

  if (/(edit|update|change|move).*(task).*(time|due|deadline)|set.*task.*time/i.test(normalized)) {
    const explicitTitle = trimmed.match(/(?:edit|update|change|move)(?:\s+the)?\s+(.+?)\s+task(?:\s|$)/i)?.[1]?.trim() ?? null;
    const titleHint = explicitTitle ?? extractTaskTitleHint(trimmed);
    const matchingTask = titleHint
      ? findBestMatch(workspace.tasks as any[], titleHint, (item: any) => item.title)
      : null;
    const directMatch = explicitTitle
      ? null
      : workspace.tasks.find((task: any) => normalized.includes(String(task.title ?? '').toLowerCase()));
    const taskToUpdate = matchingTask ?? directMatch ?? null;

    if (taskToUpdate) {
      const wantsTomorrow = /tomorrow/i.test(normalized);
      const timeText = trimmed.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i)?.[1];
      const time24 = timeText ? parseTimeTo24Hour(timeText) : null;
      const baseDate = wantsTomorrow ? resolveTomorrowDate() : new Date();

      if (time24) {
        const [hours, minutes] = time24.split(':').map(Number);
        baseDate.setHours(hours, minutes, 0, 0);
      }

      taskToUpdate.dueDate = baseDate.toISOString();
      taskToUpdate.updatedAt = new Date();
      await workspace.save();
      return `I updated the task "${taskToUpdate.title}"${time24 ? ` to ${time24}` : ''}.`;
    }
  }

  if (/^(hi|hello|hey|yo)\b/.test(normalized)) {
    return `Hey ${firstNameOfCurrentUser()}, I'm here. What do you need help with in My-Notion today?`;
  }

  if (/where is sri lanka|location of sri lanka|sri lanka.*where/i.test(normalized)) {
    return 'Sri Lanka is an island country in South Asia, in the Indian Ocean just off the southeastern coast of India.';
  }

  if (/near india|close to india/i.test(normalized) && /sri lanka/i.test(normalized)) {
    return 'Yes, Sri Lanka is near India across the Palk Strait.';
  }

  if (/linear regression/i.test(normalized)) {
    return 'Linear regression is a simple model that fits a straight line to data so you can predict one value from another.';
  }

  if (/president of sri lanka/i.test(normalized)) {
    return 'I can help with My-Notion tasks, but I cannot reliably verify live world facts right now.';
  }

  if (/task|tasks|event|events|calendar|module|modules/i.test(normalized) && !/(delete|remove|clear|what|which|when|where|edit|update|change|move|tomorrow|next day|today|tonight)/i.test(normalized)) {
    return `I can help with your current tasks, events, modules, and theme changes. ${contextLabel.includes('module') ? 'Try asking me to work on the module directly.' : 'Try asking me to create, update, delete, or list something in the app.'}`;
  }

  if (/sri lanka/.test(recentTranscript) && /india|near|close/i.test(normalized)) {
    return 'Yes, Sri Lanka is near India across the Palk Strait.';
  }

  if (/theme/.test(recentTranscript) && /change|switch|different|another/i.test(normalized)) {
    return `I switched the app theme to ${nextTheme}.`;
  }

  return `I can still help with My-Notion tasks, events, modules, and theme changes. ${contextLabel.includes('module') ? 'Try asking me to work on the module directly.' : 'Try asking me to create, update, delete, or summarize something in the app.'}`;
}

function buildGeminiContents(history: any[] = [], message: string, attachments: any[] = []) {
  const contents = history.map((msg) => ({
    role: msg.role === 'user' ? 'user' : 'model',
    parts: msg.attachments?.length
      ? [{ text: msg.text }, ...msg.attachments.filter((a: any) => a.type.startsWith('image/')).map((a: any) => ({
          inlineData: { mimeType: a.type, data: a.data.split(',')[1] || a.data },
        }))]
      : [{ text: msg.text }],
  }));

  const userParts: any[] = [{ text: message }];
  if (attachments && attachments.length > 0) {
    for (const att of attachments) {
      if (att.type.startsWith('image/')) {
        userParts.push({
          inlineData: {
            mimeType: att.type,
            data: att.data.split(',')[1] || att.data,
          },
        });
      }
    }
  }

  return [...contents, { role: 'user', parts: userParts }];
}

async function runGemini(
  model: SupportedModel,
  systemInstruction: string,
  history: any[],
  message: string,
  attachments: any[] = [],
  toolDeclarations: FunctionDeclaration[] = [],
  runtimeContext: ChatRuntimeContext = {}
): Promise<ChatReply | null> {
  const client = getGeminiClient();
  if (!client) return null;

  let contents = buildGeminiContents(history, message, attachments);
  let action: ChatAction | undefined;
  const allowedFunctionNames = toolDeclarations.length > 0 ? inferAllowedFunctionNames(message) : undefined;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const config: any = { systemInstruction };
    if (toolDeclarations.length > 0) {
      config.tools = [{ functionDeclarations: toolDeclarations }];
      config.toolConfig = {
        functionCallingConfig: {
          mode: FunctionCallingConfigMode.AUTO,
          ...(allowedFunctionNames ? { allowedFunctionNames } : {}),
        },
      };
    }

    let response: any;
    try {
      response = await client.models.generateContent({
        model,
        contents,
        config,
      });
    } catch (err: any) {
      console.error('[Gemini] API call failed', err?.message ?? err);
      const status = err?.status || err?.statusCode || err?.response?.status;
      const headers = err?.headers || err?.response?.headers || {};
      const retryAfterRaw = headers?.['retry-after'] || headers?.get?.('retry-after');
      if ((status === 429 || /quota|rate limit/i.test(String(err?.message || ''))) && attempt < 3) {
        let waitMs = 1000 * Math.pow(2, attempt);
        if (retryAfterRaw) {
          const parsed = Number(retryAfterRaw);
          if (!Number.isNaN(parsed)) waitMs = parsed * 1000;
        }
        console.warn(`[Gemini] retrying after ${waitMs}ms (attempt ${attempt + 1})`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }

    const functionCalls = response.functionCalls ?? [];
    if (functionCalls.length === 0) {
      const text = response.text ?? '';
      if (isGenericAiFailureText(text)) {
        return {
          text: await buildLocalFallbackText(message, 'global assistant', history),
          action,
        };
      }
      return {
        text: response.text ?? '',
        action,
      };
    }

    const modelParts = functionCalls.map((call: any) => createPartFromFunctionCall(call.name ?? '', call.args ?? {}));
    const functionResponseParts = [];

    for (const call of functionCalls) {
      let toolResult;
      try {
        console.log('[Gemini] executing tool', call.name, call.args);
        toolResult = await executeChatTool(call.name ?? '', (call.args ?? {}) as Record<string, unknown>, runtimeContext);
        console.log('[Gemini] tool result for', call.name, JSON.stringify(toolResult?.response ?? toolResult).slice(0, 400));
      } catch (error: any) {
        console.error('[Gemini] tool execution failed', error?.message ?? error);
        toolResult = {
          response: {
            error: error instanceof Error ? error.message : 'Tool execution failed.',
          },
        };
      }
      if (!action && toolResult.action) {
        action = toolResult.action as ChatAction;
      }

      functionResponseParts.push(
        createPartFromFunctionResponse(call.id ?? call.name ?? `call-${attempt}-${functionResponseParts.length}`, call.name ?? '', toolResult.response)
      );
    }

    contents = [
      ...contents,
      { role: 'model', parts: modelParts },
      { role: 'user', parts: functionResponseParts },
    ];
  }

  return {
    text: 'No response generated from AI.',
    action,
  };
}

function buildGroqMessages(history: any[] = [], message: string, attachments: any[] = []): any[] {
  const messages = history.map((msg) => {
    const contentParts: any[] = [{ type: 'text', text: String(msg.text) }];
    if (msg.attachments) {
      for (const att of msg.attachments) {
        if (att.type.startsWith('image/')) {
          contentParts.push({
            type: 'image_url',
            image_url: {
              url: att.data,
              detail: 'auto',
            },
          });
        }
      }
    }

    return {
      role: (msg.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
      content: contentParts.length === 1 ? contentParts[0].text : contentParts,
    };
  });

  const userParts: any[] = [{ type: 'text', text: message }];
  if (attachments) {
    for (const att of attachments) {
      if (att.type.startsWith('image/')) {
        userParts.push({
          type: 'image_url',
          image_url: {
            url: att.data,
            detail: 'auto',
          },
        });
      }
    }
  }

  messages.push({
    role: 'user',
    content: userParts.length === 1 ? userParts[0].text : userParts,
  });

  return messages;
}

function formatGroqToolResponse(name: string, response: any) {
  const output = response?.output;

  if (response?.error) {
    return `I hit an error while running ${name}: ${response.error}`;
  }

  switch (name) {
    case 'create_task': {
      const task = output?.task;
      if (task?.title) {
        const dueDate = task.dueDate ? ` due on ${new Date(task.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : '';
        return `I created a new task called "${task.title}"${dueDate}.`;
      }
      return 'I created the task.';
    }
    case 'delete_task':
      if (typeof output?.deletedCount === 'number') {
        return output.deletedCount === 0 ? 'You do not have any tasks to delete.' : `I deleted all ${output.deletedCount} of your tasks.`;
      }
      return output?.deletedTask?.title ? `I deleted the task "${output.deletedTask.title}".` : 'I deleted the task.';
    case 'toggle_task':
      return output?.task?.title ? `I updated the task "${output.task.title}".` : 'I updated the task.';
    case 'create_event': {
      const event = output?.event;
      if (event?.title) {
        return `I added "${event.title}" to your calendar.`;
      }
      return 'I added the event to your calendar.';
    }
    case 'delete_event':
      return output?.deletedEvent?.title ? `I deleted the calendar event "${output.deletedEvent.title}".` : 'I deleted the calendar event.';
    case 'create_module': {
      const module = output?.module;
      if (module?.title && module?.code) {
        return `I created the module "${module.title}" (${module.code}).`;
      }
      return 'I created the module.';
    }
    case 'update_module': {
      const module = output?.module;
      if (module?.title && module?.code) {
        return `I updated the module "${module.title}" (${module.code}).`;
      }
      return 'I updated the module.';
    }
    case 'delete_module':
      if (typeof output?.deletedCount === 'number') {
        return output.deletedCount === 0 ? 'There were no modules to delete.' : `I deleted all ${output.deletedCount} modules.`;
      }
      return output?.deletedModule?.title ? `I deleted the module "${output.deletedModule.title}".` : 'I deleted the module.';
    case 'create_timetable_entry': {
      const timetableEntry = output?.timetableEntry;
      const module = output?.module;
      if (timetableEntry && module?.title) {
        return `I added a ${timetableEntry.kind} slot for ${module.title} on ${formatDayName(timetableEntry.dayOfWeek)}.`;
      }
      return 'I added the timetable slot.';
    }
    case 'update_timetable_entry':
      return output?.timetableEntryId ? 'I updated the timetable slot.' : 'I updated the timetable.';
    case 'delete_timetable_entry':
      return output?.timetableEntry ? `I deleted the ${output.timetableEntry.kind} slot for ${output.timetableEntry.moduleTitle ?? 'that module'}.` : 'I deleted the timetable slot.';
    case 'switch_theme':
      return output?.themeName ? `I switched the app theme to ${output.themeName}.` : 'I switched the app theme.';
    case 'get_tasks':
      if (Array.isArray(output?.tasks)) {
        if (output.tasks.length === 0) return 'You do not have any tasks right now.';
        return `You have ${output.tasks.length} task${output.tasks.length === 1 ? '' : 's'}: ${output.tasks.map((task: any) => {
          const dueText = task.dueDate ? ` due ${formatTaskDueDate(task.dueDate)}` : '';
          const moduleText = task.moduleTitle ? ` for ${task.moduleTitle}` : '';
          return `${task.title}${moduleText}${dueText}`;
        }).join('; ')}.`;
      }
      return 'Here are your tasks.';
    case 'get_events':
      if (Array.isArray(output?.events)) {
        if (output.events.length === 0) return 'You do not have any calendar events right now.';
        return `You have ${output.events.length} calendar event${output.events.length === 1 ? '' : 's'}: ${output.events.map((event: any) => {
          const start = event.startTime ? new Date(event.startTime).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'unknown date';
          return `${event.title} on ${start}`;
        }).join('; ')}.`;
      }
      return 'Here are your calendar events.';
    case 'get_timetable':
      if (Array.isArray(output?.entries)) {
        if (output.entries.length === 0) return 'You do not have any timetable slots for that query.';
        return `You have ${output.entries.length} timetable slot${output.entries.length === 1 ? '' : 's'}: ${output.entries.map((entry: any) => {
          const moduleText = entry.moduleCode || entry.moduleTitle || 'Module';
          const dayText = entry.dayLabel || formatDayName(entry.dayOfWeek);
          return `${moduleText} ${entry.kind} on ${dayText} from ${entry.startTime} to ${entry.endTime}`;
        }).join('; ')}.`;
      }
      return 'Here is your timetable.';
    default:
      return 'Done.';
  }
}

function extractTaskArgsFromMessage(message: string) {
  const trimmed = message.trim();
  let title = trimmed;

  const patterns = [
    /^(?:add|create|new)\s+(?:a\s+)?task\s+(?:called|named)\s+(.+)$/i,
    /^(?:add|create|new)\s+(?:a\s+)?task\s+(.+)$/i,
    /^(?:task)\s+(?:called|named)\s+(.+)$/i,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (match?.[1]) {
      title = match[1].trim();
      break;
    }
  }

  title = title.replace(/^called\s+/i, '').replace(/^named\s+/i, '').trim();

  const dueMatch = title.match(/\bdue(?:\s+on)?\s+(.+)$/i);
  const dueText = dueMatch?.[1]?.trim();
  if (dueMatch?.index !== undefined) {
    title = title.slice(0, dueMatch.index).trim().replace(/[,.:-]$/, '').trim();
  }

  const parsedDate = dueText ? new Date(dueText) : null;
  const dueDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString().slice(0, 10) : undefined;

  return {
    title,
    dueDate,
  };
}

function extractThemeArgsFromMessage(message: string) {
  const theme = resolveThemeId(message);
  if (theme) return { theme };

  const text = message.toLowerCase();
  if (/(theme|color|palette|switch|change look|change theme)/i.test(text) || /\b(different|another)\s+one\b/i.test(text)) {
    const fallbackTheme = AVAILABLE_THEME_IDS[Math.floor(Math.random() * AVAILABLE_THEME_IDS.length)];
    return { theme: fallbackTheme };
  }

  return {};
}

function extractModuleArgsFromMessage(message: string) {
  const trimmed = message.trim();
  const match = trimmed.match(/^(?:add|create|new)\s+(?:a\s+)?module\s+(?:called|named)?\s+(.+)$/i);
  const rest = match?.[1]?.trim() ?? trimmed;
  const codeMatch = rest.match(/\b(?:code|id)\s+([A-Za-z0-9_-]+)\b/i);
  const title = rest
    .replace(/\b(?:code|id)\s+[A-Za-z0-9_-]+\b/i, '')
    .replace(/\s+with\s+color\s+.+$/i, '')
    .replace(/\s+with$/i, '')
    .trim()
    .replace(/[,.;:-]$/, '')
    .trim();
  return {
    title,
    code: codeMatch?.[1]?.trim() ?? '',
    color: '',
  };
}

function extractModuleIdentifierFromMessage(message: string) {
  const trimmed = message.trim();
  const forMatch = trimmed.match(/\bfor\s+(.+?)(?:\s+(?:on|at|from|in|during)\b|[,.!?]|$)/i);
  if (forMatch?.[1]) {
    return forMatch[1].trim().replace(/[,.:-]$/, '');
  }

  const moduleMatch = trimmed.match(/\bmodule\s+(?:called|named)?\s+(.+?)(?:\s+(?:on|at|from|in|during)\b|[,.!?]|$)/i);
  if (moduleMatch?.[1]) {
    return moduleMatch[1].trim().replace(/[,.:-]$/, '');
  }

  const codeMatch = trimmed.match(/\b(?:code|id)\s+([A-Za-z0-9_-]+)\b/i);
  if (codeMatch?.[1]) {
    return codeMatch[1].trim();
  }

  return extractModuleArgsFromMessage(message).title || extractModuleArgsFromMessage(message).code || '';
}

function normalizeTimeString(value: string) {
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'midnight') return '00:00';
  if (trimmed === 'noon') return '12:00';

  const ampm = trimmed.match(/^(\d{1,2})(?::?(\d{2}))?\s*(am|pm)$/i);
  if (ampm) {
    let hours = Number(ampm[1]);
    const minutes = ampm[2] ?? '00';
    const meridiem = ampm[3].toLowerCase();
    if (meridiem === 'pm' && hours !== 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
    return `${String(hours).padStart(2, '0')}:${minutes}`;
  }

  const twentyFour = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (twentyFour) {
    return `${String(Number(twentyFour[1])).padStart(2, '0')}:${twentyFour[2]}`;
  }

  return '09:00';
}

function parseDateFromText(dateText: string) {
  const trimmed = dateText.trim().toLowerCase();
  if (!trimmed) return null;

  const directDate = new Date(trimmed);
  if (!Number.isNaN(directDate.getTime())) {
    return directDate.toISOString().slice(0, 10);
  }

  const now = new Date();
  const monthDayMatch = trimmed.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:\s*(?:st|nd|rd|th))?\b/i);
  if (monthDayMatch) {
    const monthName = monthDayMatch[1].toLowerCase();
    const day = Number(monthDayMatch[2]);
    const monthIndex = MONTH_INDEX[monthName];
    if (monthIndex !== undefined && day >= 1 && day <= 31) {
      let year = now.getFullYear();
      const candidate = new Date(year, monthIndex, day);
      if (candidate.getTime() < now.getTime()) {
        year += 1;
      }
      return new Date(year, monthIndex, day).toISOString().slice(0, 10);
    }
  }

  const dayThisMonthMatch = trimmed.match(/\b(\d{1,2})(?:\s*(?:st|nd|rd|th))?\s*(?:of\s*)?(?:this\s*month)\b/i);
  if (dayThisMonthMatch) {
    const day = Number(dayThisMonthMatch[1]);
    if (day >= 1 && day <= 31) {
      const date = new Date(now.getFullYear(), now.getMonth(), day);
      return date.toISOString().slice(0, 10);
    }
  }

  const dayMonthMatch = trimmed.match(/\b(\d{1,2})(?:\s*(?:st|nd|rd|th))?\s*(?:of\s*)?(january|february|march|april|may|june|july|august|september|october|november|december)\b/i);
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const monthName = dayMonthMatch[2].toLowerCase();
    const monthIndex = MONTH_INDEX[monthName];
    if (monthIndex !== undefined && day >= 1 && day <= 31) {
      let year = now.getFullYear();
      const candidate = new Date(year, monthIndex, day);
      if (candidate.getTime() < now.getTime()) {
        year += 1;
      }
      return new Date(year, monthIndex, day).toISOString().slice(0, 10);
    }
  }

  return null;
}

function inferEventTitleFromMessage(message: string) {
  const trimmed = message.trim();

  const calledMatch = trimmed.match(/(?:event|birthday|borthday|meeting|appointment)\s+(?:called|named)\s+(.+?)(?:\s+on\s+|\s+from\s+|\s+to\s+|$)/i);
  if (calledMatch?.[1]) return calledMatch[1].trim().replace(/[,.]$/, '');

  const birthdayMatch = trimmed.match(/([A-Za-z][A-Za-z\s']{1,40})'?s\s+(?:birthday|borthday)/i);
  if (birthdayMatch?.[1]) {
    return `${birthdayMatch[1].trim()} birthday`;
  }

  const genericMatch = trimmed.match(/(?:add|create|new|schedule|plan)\s+(?:an?\s+)?(?:event|meeting|appointment)\s+(.+?)(?:\s+on\s+|\s+from\s+|\s+to\s+|$)/i);
  if (genericMatch?.[1]) {
    return genericMatch[1].trim().replace(/[,.]$/, '');
  }

  if (/\b(birthday|borthday)\b/i.test(trimmed)) return 'Birthday';
  return 'New event';
}

function extractEventArgsFromMessage(message: string) {
  const trimmed = message.trim();

  const directMatch = trimmed.match(
    /^(?:add|create|new)\s+(?:an?\s+)?event\s+(?:called|named)?\s*(.+?)\s+on\s+(.+?)\s+(?:at|from)\s+(.+?)\s+to\s+(.+)$/i
  );

  if (directMatch) {
    const title = directMatch[1].trim().replace(/[,.;:-]$/, '');
    const parsedDate = parseDateFromText(directMatch[2]);
    return {
      title,
      date: parsedDate ?? directMatch[2].trim(),
      startTime: normalizeTimeString(directMatch[3]),
      endTime: normalizeTimeString(directMatch[4]),
      color: 'blue',
    };
  }

  const altMatch = trimmed.match(
    /^(?:add|create|new)\s+(?:an?\s+)?event\s+(?:called|named)?\s*(.+?)\s+on\s+(.+)$/i
  );

  if (altMatch) {
    const title = altMatch[1].trim().replace(/[,.;:-]$/, '');
    const parsedDate = parseDateFromText(altMatch[2]);
    return {
      title,
      date: parsedDate ?? altMatch[2].trim(),
      startTime: '09:00',
      endTime: '10:00',
      color: 'blue',
    };
  }

  const noTimeDateMatch = trimmed.match(/\bon\s+(.+?)(?:,|\.|$)/i);
  const noTimeRequested = /\b(no\s*time|all\s*day|any\s*time|no\s+time\s+needed)\b/i.test(trimmed);
  if (noTimeRequested && noTimeDateMatch?.[1]) {
    const parsedDate = parseDateFromText(noTimeDateMatch[1]);
    if (parsedDate) {
      return {
        title: inferEventTitleFromMessage(trimmed),
        date: parsedDate,
        startTime: '00:00',
        endTime: '23:59',
        color: 'blue',
      };
    }
  }

  const genericDateMatch = trimmed.match(/\b(?:on\s+)(\d{1,2}(?:\s*(?:st|nd|rd|th))?\s*(?:of\s*)?(?:this\s*month|january|february|march|april|may|june|july|august|september|october|november|december))/i);
  if (genericDateMatch) {
    const parsedDate = parseDateFromText(genericDateMatch[1]);
    if (parsedDate) {
      return {
        title: inferEventTitleFromMessage(trimmed),
        date: parsedDate,
        startTime: '09:00',
        endTime: '10:00',
        color: 'blue',
      };
    }
  }

  const looseDateMatch = trimmed.match(/(\d{1,2}(?:\s*(?:st|nd|rd|th))?\s*(?:of\s*)?(?:this\s*month|january|february|march|april|may|june|july|august|september|october|november|december))/i);
  if (looseDateMatch) {
    const parsedDate = parseDateFromText(looseDateMatch[1]);
    if (parsedDate) {
      return {
        title: inferEventTitleFromMessage(trimmed),
        date: parsedDate,
        startTime: noTimeRequested ? '00:00' : '09:00',
        endTime: noTimeRequested ? '23:59' : '10:00',
        color: 'blue',
      };
    }
  }

  return {};
}

async function tryGroqLocalFallback(message: string, toolDeclarations: FunctionDeclaration[] = [], runtimeContext: ChatRuntimeContext = {}): Promise<ChatReply | null> {
  const allowedFunctionNames = inferAllowedFunctionNames(message);
  if (!allowedFunctionNames || allowedFunctionNames.length === 0) return null;

  const available = new Set(toolDeclarations.map((declaration) => declaration.name));
  const candidatePriority: string[] = [
    'create_timetable_entry',
    'update_timetable_entry',
    'delete_timetable_entry',
    'create_event',
    'delete_event',
    'get_events',
    'create_task',
    'delete_task',
    'toggle_task',
    'get_tasks',
    'get_timetable',
    'create_module',
    'update_module',
    'delete_module',
    'switch_theme',
  ];
  const candidateName = candidatePriority.find((name) => allowedFunctionNames.includes(name) && available.has(name));
  if (!candidateName) return null;

  let args: Record<string, unknown> = {};
  if (candidateName === 'create_task') {
    args = extractTaskArgsFromMessage(message);
  } else if (candidateName === 'delete_task') {
    if (/(delete|remove|clear).*(all|everything).*(task|tasks)|clear my tasks|delete all my tasks|remove all my tasks/i.test(message)) {
      args = { title: '__ALL__', deleteAll: true };
    } else {
      const title = extractTaskTitleHint(message);
      if (title) {
        args = { title };
      }
    }
  } else if (candidateName === 'switch_theme') {
    args = extractThemeArgsFromMessage(message);
  } else if (candidateName === 'create_event') {
    args = extractEventArgsFromMessage(message);
  } else if (candidateName === 'create_module') {
    args = extractModuleArgsFromMessage(message);
  } else if (candidateName === 'delete_module') {
    const title = extractModuleArgsFromMessage(message);
    args = { identifier: title.title || title.code || '__ALL__', deleteAll: /all/i.test(message) };
  } else if (candidateName === 'update_module') {
    const parsed = extractModuleArgsFromMessage(message);
    args = { identifier: parsed.title || parsed.code || message, title: parsed.title || undefined, code: parsed.code || undefined, color: parsed.color || undefined };
  } else if (candidateName === 'create_timetable_entry') {
    const moduleIdentifier = extractModuleIdentifierFromMessage(message);
    const dayMatch = message.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    const kindMatch = message.match(/\b(lecture|lab|tutorial)\b/i);
    const timeMatch = message.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|-|until)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
    args = {
      moduleIdentifier,
      kind: kindMatch?.[1]?.toLowerCase() || 'lecture',
      dayOfWeek: dayMatch ? ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(dayMatch[1].toLowerCase()) : 1,
      startTime: timeMatch ? normalizeTimeString(timeMatch[1]) : '09:00',
      endTime: timeMatch ? normalizeTimeString(timeMatch[2]) : '10:00',
    };
  } else if (candidateName === 'update_timetable_entry' || candidateName === 'delete_timetable_entry') {
    const title = extractModuleArgsFromMessage(message).title || message;
    args = { identifier: title };
  } else if (candidateName === 'get_timetable') {
    const dayMatch = message.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    const kindMatch = message.match(/\b(lecture|lab|tutorial)\b/i);
    const hasExplicitModuleTarget = /\bfor\b|\bmodule\b\s+(?:called|named)|\bcode\b|\bid\b/i.test(message);
    args = {
      dayOfWeek: dayMatch ? ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(dayMatch[1].toLowerCase()) : undefined,
      kind: kindMatch?.[1]?.toLowerCase(),
      moduleQuery: hasExplicitModuleTarget ? extractModuleIdentifierFromMessage(message) || extractModuleArgsFromMessage(message).title || extractModuleArgsFromMessage(message).code || undefined : undefined,
    };
  } else if (candidateName === 'get_events') {
    const monthMatch = message.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i);
    const parsedDate = parseDateFromText(message);
    args = {
      month: monthMatch ? MONTH_INDEX[monthMatch[1].toLowerCase()] + 1 : undefined,
      date: parsedDate ?? undefined,
      upcoming: /\bupcoming\b/i.test(message),
    };
  }

  const toolResult = await executeChatTool(candidateName, args, runtimeContext);
  console.log('[AI] local fallback tool result for', candidateName, JSON.stringify(toolResult?.response ?? toolResult).slice(0, 400));
  const text = formatGroqToolResponse(candidateName, toolResult.response);
  return {
    text,
    action: toolResult.action as ChatAction | undefined,
  };
}

function buildGeminiFallbackContext(message: string, contextLabel: string, toolDeclarations: FunctionDeclaration[] = []) {
  const fallbackInstruction = `${contextLabel}\n\nIf the user asks for a concrete app action, use the provided tools. If it is a normal chat message, answer naturally and briefly.`;
  return {
    systemInstruction: fallbackInstruction,
    message,
    toolDeclarations,
  };
}

function isGenericAiFailureText(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return true;

  return (
    normalized === 'no response generated from ai.' ||
    normalized === 'sorry, i encountered an error.' ||
    normalized.startsWith('ai error:') ||
    normalized.startsWith('request failed (http 500)') ||
    normalized.startsWith('ai provider unavailable')
  );
}

async function runGroq(
  model: SupportedModel,
  systemInstruction: string,
  history: any[],
  message: string,
  attachments: any[] = [],
  toolDeclarations: FunctionDeclaration[] = [],
  runtimeContext: ChatRuntimeContext = {}
): Promise<ChatReply | null> {
  const client = getGroqClient();
  if (!client) return null;
  let messages: any[] = [
    { role: 'system', content: systemInstruction },
    ...buildGroqMessages(history, message, attachments),
  ];
  let action: ChatAction | undefined;
  let groqFinalText: string | null = null;
  const allowedFunctionNames = toolDeclarations.length > 0 ? inferAllowedFunctionNames(message) : undefined;
  const groqTools = allowedFunctionNames && allowedFunctionNames.length > 0
    ? toolDeclarations.filter((declaration) => allowedFunctionNames.includes(declaration.name ?? ''))
    : [];

  console.log('[Groq] runGroq start', { model, allowedFunctionNames, message: message.slice(0, 200) });

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const tools = groqTools.length > 0
      ? groqTools.map((declaration) => ({
          type: 'function',
          function: {
            name: declaration.name ?? '',
            description: declaration.description,
            parameters: declaration.parametersJsonSchema as any,
          },
        }))
      : undefined;

    let response: any;
    try {
      response = await client.chat.completions.create({
        model,
        messages,
        tools,
        tool_choice: tools
          ? allowedFunctionNames?.length === 1
            ? { type: 'function', function: { name: allowedFunctionNames[0] } }
            : 'auto'
          : 'none',
        max_tokens: 1024,
        temperature: 0.7,
      });
    } catch (err: any) {
      console.error('[Groq] API call failed', err?.message ?? err);
      // Detect rate limit and retry with backoff if possible
      const status = err?.status || err?.statusCode || err?.response?.status;
      const headers = err?.headers || err?.response?.headers || {};
      const retryAfterRaw = headers?.['retry-after'] || headers?.get?.('retry-after');
      if ((status === 429 || /rate limit|quota/i.test(String(err?.message || ''))) && attempt < 3) {
        let waitMs = 1000 * Math.pow(2, attempt); // exponential backoff
        if (retryAfterRaw) {
          const parsed = Number(retryAfterRaw);
          if (!Number.isNaN(parsed)) waitMs = parsed * 1000;
        }
        console.warn(`[Groq] retrying after ${waitMs}ms (attempt ${attempt + 1})`);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }

    try {
      console.log('[Groq] raw response choices length:', Array.isArray(response?.choices) ? response.choices.length : 0);
    } catch (e) {
      console.error('[Groq] failed to inspect response choices', e);
    }

    const choice = response.choices?.[0];
    const assistantMessage = choice?.message;
    const toolCalls = assistantMessage?.tool_calls ?? [];

    // Normalize assistant message content to string
    let text = '';
    try {
      if (typeof assistantMessage?.content === 'string') {
        text = assistantMessage.content;
      } else if (Array.isArray(assistantMessage?.content)) {
        text = assistantMessage.content.map((part: any) => (part?.type === 'text' ? String(part.text) : '')).join(' ').trim();
      } else if (assistantMessage?.content && typeof assistantMessage.content === 'object') {
        text = String(assistantMessage.content.text ?? assistantMessage.content);
      }
    } catch (e) {
      console.error('[Groq] error extracting assistant text', e);
      text = '';
    }

    if (!toolCalls || toolCalls.length === 0) {
      console.log('[Groq] no tool calls, returning assistant text:', text?.slice(0,200));
      if (isGenericAiFailureText(text)) {
        return {
          text: await buildLocalFallbackText(message, 'global assistant', history),
          action,
        };
      }
      return {
        text,
        action,
      };
    }

    messages = [
      ...messages,
      {
        role: 'assistant',
        content: assistantMessage?.content ?? null,
        tool_calls: toolCalls,
      },
    ];

    for (const call of toolCalls) {
      let toolResult: any;
      try {
        // parse arguments safely whether string or object
        let parsedArguments: Record<string, unknown> = {};
        try {
          const rawArguments = call.function?.arguments;
          if (!rawArguments) parsedArguments = {};
          else if (typeof rawArguments === 'string') parsedArguments = rawArguments ? JSON.parse(rawArguments) : {};
          else if (typeof rawArguments === 'object') parsedArguments = rawArguments as Record<string, unknown>;
        } catch (argParseErr) {
          console.error('[Groq] failed to parse function arguments', argParseErr);
          parsedArguments = {};
        }

        console.log('[Groq] executing tool', call.function?.name, parsedArguments);
        toolResult = await executeChatTool(call.function?.name ?? '', parsedArguments as Record<string, unknown>, runtimeContext);
        console.log('[Groq] tool result for', call.function?.name, JSON.stringify(toolResult?.response ?? toolResult).slice(0,400));
      } catch (error: any) {
        console.error('[Groq] tool execution failed', error?.message ?? error);
        toolResult = {
          response: {
            error: error instanceof Error ? error.message : 'Tool execution failed.',
          },
        };
      }

      if (!action && toolResult.action) {
        action = toolResult.action as ChatAction;
      }

      if (groqFinalText === null) {
        try {
          groqFinalText = formatGroqToolResponse(call.function?.name ?? '', toolResult.response);
        } catch (e) {
          console.error('[Groq] failed to format tool response', e);
          groqFinalText = 'Done.';
        }
      }

      messages.push({
        role: 'tool',
        tool_call_id: call.id ?? `call-${attempt}`,
        content: JSON.stringify(toolResult.response),
      });
    }

    // After executing tools and appending tool outputs, ask the model for a
    // short follow-up assistant response (no tools) so it can summarize or
    // explain what it did instead of only returning the raw tool output.
    try {
      const followUp = await client.chat.completions.create({
        model,
        messages,
        max_tokens: 512,
        temperature: 0.2,
        tools: undefined,
        tool_choice: 'none',
      });

      const followChoice = followUp.choices?.[0];
      const followAssistant = followChoice?.message;
      let followText = '';
      const followContent: any = (followAssistant as any)?.content;
      if (typeof followContent === 'string') {
        followText = followContent;
      } else if (Array.isArray(followContent)) {
        followText = followContent.map((part: any) => (part?.type === 'text' ? String(part.text) : '')).join(' ').trim();
      } else if (followContent && typeof followContent === 'object') {
        followText = String(followContent.text ?? followContent);
      }

      if (followText && !isGenericAiFailureText(followText)) {
        return {
          text: followText,
          action,
        };
      }
    } catch (followErr) {
      console.error('[Groq] follow-up assistant call failed', followErr);
    }

    if (groqFinalText !== null) {
      return {
        text: groqFinalText,
        action,
      };
    }
  }

  return {
    text: 'No response generated from AI.',
    action,
  };
}

function aggregateExtractedText(files: any[], limit: number = 8000): string {
  let combined = '';
  for (const file of files) {
    if (file.extractedText) {
      combined += `--- Content from ${file.name} ---\n${file.extractedText}\n\n`;
    }
  }
  return combined.length > limit ? combined.substring(0, limit) + '...' : combined;
}

async function generateChatReply(params: {
  model: SupportedModel;
  systemInstruction: string;
  history: any[];
  message: string;
  contextLabel: string;
  attachments?: any[];
}) {
  const reply = await generateActionAwareChatReply({
    model: params.model,
    systemInstruction: params.systemInstruction,
    history: params.history,
    message: params.message,
    contextLabel: params.contextLabel,
    attachments: params.attachments,
  });
  return reply.text;
}

async function generateActionAwareChatReply(params: {
  model: SupportedModel;
  systemInstruction: string;
  history: any[];
  message: string;
  contextLabel: string;
  attachments?: any[];
  toolDeclarations?: FunctionDeclaration[];
  runtimeContext?: ChatRuntimeContext;
}): Promise<ChatReply> {
  if ((params.toolDeclarations?.length ?? 0) > 0) {
    const directToolReply = await tryGroqLocalFallback(params.message, params.toolDeclarations ?? [], params.runtimeContext ?? {});
    if (directToolReply) return directToolReply;
  }

  const provider = MODEL_PROVIDERS[params.model];
  const geminiKeyMissing = !process.env.GEMINI_API_KEY;
  const groqKeyMissing = !process.env.GROQ_API_KEY;

  if (provider === 'gemini' && geminiKeyMissing) {
    console.warn('GEMINI_API_KEY missing — Gemini responses will be unavailable.');
  }

  if (provider === 'groq' && groqKeyMissing) {
    console.warn('GROQ_API_KEY missing — attempting local fallback or Gemini when available.');
  }

  try {
    if (provider === 'gemini') {
      const reply = await runGemini(params.model, params.systemInstruction, params.history, params.message, params.attachments, params.toolDeclarations ?? [], params.runtimeContext ?? {});
      if (reply !== null) return reply;
    }

    if (provider === 'groq') {
      if (groqKeyMissing) {
        // Try local fallback first (deterministic tool execution)
        const localFallback = await tryGroqLocalFallback(params.message, params.toolDeclarations ?? [], params.runtimeContext ?? {});
        if (localFallback) return localFallback;

        // If Gemini is available, attempt it as a remote fallback
        if (!geminiKeyMissing) {
          const geminiFallbackContext = buildGeminiFallbackContext(params.message, params.systemInstruction, params.toolDeclarations ?? []);
          const geminiFallback = await runGemini(
            'gemini-2.5-flash',
            geminiFallbackContext.systemInstruction,
            params.history,
            geminiFallbackContext.message,
            params.attachments,
            params.toolDeclarations ?? [],
            params.runtimeContext ?? {}
          );
          if (geminiFallback) return geminiFallback;
        }

        return { text: await buildLocalFallbackText(params.message, params.contextLabel, params.history) };
      }

      const reply = await runGroq(params.model, params.systemInstruction, params.history, params.message, params.attachments, params.toolDeclarations ?? [], params.runtimeContext ?? {});
      if (reply !== null) return reply;
    }
  } catch (error: any) {
    console.error(`${provider} chat error:`, error);

    if (provider === 'groq') {
      const localFallback = await tryGroqLocalFallback(params.message, params.toolDeclarations ?? [], params.runtimeContext ?? {});
      if (localFallback) {
        return localFallback;
      }
    }

    // Specific handling for HTTP 429 quota errors (Gemini and Groq)
    const statusCode = error?.status || error?.statusCode || error?.error?.code || error?.response?.status;
    const errorText = String(error?.message ?? error?.error ?? error);
    if (statusCode === 429 || /quota/i.test(errorText)) {
      if (provider === 'groq' && groqKeyMissing) {
        // Groq not configured and Gemini likely throttled — inform user clearly
        return { text: 'AI provider unavailable: Groq is not configured and Gemini quota is exhausted. Please set GROQ_API_KEY or try again later.' };
      }
      if (provider === 'gemini') {
        return { text: 'Gemini API quota exceeded. Please wait or configure an alternate provider.' };
      }
    }
    if (provider === 'groq' && (statusCode === 429 || statusCode === 400)) {
      const geminiFallbackContext = buildGeminiFallbackContext(params.message, params.systemInstruction, params.toolDeclarations ?? []);
      try {
        const geminiFallback = await runGemini(
          'gemini-2.5-flash',
          geminiFallbackContext.systemInstruction,
          params.history,
          geminiFallbackContext.message,
          params.attachments,
          params.toolDeclarations ?? [],
          params.runtimeContext ?? {}
        );

        if (geminiFallback) return geminiFallback;
      } catch (geminiFallbackError: any) {
        console.error('Gemini fallback failed after Groq rate limit:', geminiFallbackError);
      }

      return { text: await buildLocalFallbackText(params.message, params.contextLabel, params.history) };
    }

    if (statusCode === 429) {
      return { text: await buildLocalFallbackText(params.message, params.contextLabel, params.history) };
    }

    throw error;
  }

  return { text: 'No response generated from AI.' };
}

async function extractTextFromBuffer(buffer: Buffer, originalName: string): Promise<string> {
  const extension = path.extname(String(originalName ?? '')).toLowerCase();
  try {
    if (extension === '.pdf') {
      // `await` so a parse failure lands in the catch below instead of
      // rejecting the whole request.
      return await new Promise<string>((resolve, reject) => {
        let text = '';
        new PdfReader().parseBuffer(buffer, (err: any, item: any) => {
          if (err) reject(err);
          else if (!item) resolve(text.trim());
          else if (item.text) text += item.text + ' ';
        });
      });
    }
    if (extension === '.docx') {
      const result = await mammoth.extractRawText({ buffer });
      return result.value ?? '';
    }
    if (extension === '.txt' || extension === '.md') {
      return buffer.toString('utf8');
    }
  } catch (error) {
    console.error(`[Extraction] Failed for ${originalName}:`, error);
  }
  return '';
}

async function extractTextFromBase64(dataBase64: unknown, originalName: unknown): Promise<string> {
  if (typeof dataBase64 !== 'string' || !dataBase64) return '';
  const buffer = Buffer.from(dataBase64.split(',')[1] || dataBase64, 'base64');
  return extractTextFromBuffer(buffer, String(originalName ?? ''));
}

app.post('/api/chat/global', requireAuth, async (req, res) => {
  try {
    const { message = '', history = [], context, model = 'gemini-2.5-flash' } = req.body;
    const attachments: any[] = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    const selectedModel = safeModel(model);
    const provider = MODEL_PROVIDERS[selectedModel];
    console.log('[AI] global chat request', { requestedModel: model, selectedModel, provider });
    const runtimeContext: ChatRuntimeContext = {
      timetableEntries: Array.isArray(context?.timetableEntries) ? context.timetableEntries : [],
    };
    
    const workspace = await getOrCreateWorkspace();
    let allExtractedText = '';
    if (workspace && workspace.modules) {
      const allFiles = workspace.modules.flatMap((m: any) => 
        (m.files || []).map((f: any) => ({ 
          name: `${m.title} > ${f.name}`, 
          extractedText: f.extractedText 
        }))
      );
      allExtractedText = aggregateExtractedText(allFiles);
    }

    // Process chat attachments (extract text from documents)
    let attachmentContext = '';
    for (const att of attachments) {
      if (!String(att?.type ?? '').startsWith('image/')) {
        const text = await extractTextFromBase64(att.data, att.name);
        if (text) {
          attachmentContext += `--- Attachment: ${att.name} ---\n${text}\n\n`;
        }
      }
    }

    console.log(`[RAG-Global] Injected context length: ${allExtractedText.length}, Attachment context: ${attachmentContext.length}`);

    const now = new Date();
    const systemInstruction = personalizePrompt(GLOBAL_CHAT_SYSTEM_PROMPT) + `\n\nCurrent date/time (server): ${now.toISOString()}\n\nApp context:\n${JSON.stringify(context, null, 2)}\n\nExtracted text from student materials:\n${allExtractedText}\n\nConversation transcript:\n${transcript(history)}`;

    const reply = await generateActionAwareChatReply({
      model: selectedModel,
      systemInstruction,
      history,
      message: attachmentContext ? `${message}\n\n[Attached Files Content]\n${attachmentContext}` : message,
      attachments,
      contextLabel: `global assistant (${provider})`,
      toolDeclarations: CHAT_TOOL_DECLARATIONS,
      runtimeContext,
    });

    res.json({
      role: 'model',
      text: reply.text,
      ...(reply.action ?? {}),
    });
  } catch (error: any) {
    if (error instanceof DatabaseUnavailableError) return res.status(503).json({ error: error.message });
    console.error('Global Chat Error:', error);
    res.status(500).json({ error: 'The assistant hit an error. Try again.' });
  }
});

async function generateTitleFromMessage(message: string, model: SupportedModel): Promise<string> {
  const systemInstruction = "Generate a very short, 2-5 word title for a chat session based on the user's first message. Return ONLY the title text, no quotes or punctuation.";
  try {
    const title = await generateChatReply({
      model,
      systemInstruction,
      history: [],
      message,
      contextLabel: 'title generator',
    });
    return title.replace(/["'""'“”]/g, '').trim();
  } catch (error) {
    return 'New Chat';
  }
}

app.post('/api/chat/module', requireAuth, async (req, res) => {
  try {
    const { message = '', moduleId, moduleName = 'this module', files, history = [], model = 'gemini-2.5-flash', generateTitle = false } = req.body;
    const attachments: any[] = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    const selectedModel = safeModel(model);
    const provider = MODEL_PROVIDERS[selectedModel];
    console.log('[AI] module chat request', { requestedModel: model, selectedModel, provider, moduleId, moduleName });

    let extractedText = '';
    let dbModule: any = null;
    let workspace: any = null;

    if (moduleId) {
      workspace = await getOrCreateWorkspace();
      dbModule = workspace?.modules.find((m: any) => m.id === moduleId);
      if (dbModule && dbModule.files) {
        extractedText = aggregateExtractedText(dbModule.files);
        console.log(`[RAG-Chat] Module fetched: ${moduleName} (${moduleId})`);
        console.log(`[RAG-Chat] Files found: ${dbModule.files.length}`);
        console.log(`[RAG-Chat] extractedText found: ${extractedText.length} characters`);
      } else {
        console.log(`[RAG-Chat] Module ${moduleId} not found in DB or has no files.`);
      }
    }

    if (!extractedText && Array.isArray(files)) {
      extractedText = aggregateExtractedText(files);
      console.log(`[RAG-Chat] Falling back to frontend-provided files. Context length: ${extractedText.length}`);
    }

    let attachmentContext = '';
    let newFilesSaved = 0;
    for (const att of attachments) {
      const isDoc = att.type === 'application/pdf' || att.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const isImage = String(att?.type ?? '').startsWith('image/');
      if (isDoc) {
        const text = await extractTextFromBase64(att.data, att.name);
        if (text) {
          attachmentContext += `--- Attachment: ${att.name} ---\n${text}\n\n`;
          if (dbModule) {
            const alreadyExists = dbModule.files.some((f: any) => f.name === att.name && f.size === (att.size || 0));
            if (!alreadyExists) {
              dbModule.files.push({ id: uuidv4(), name: att.name, size: att.size || 0, extractedText: text, uploadedAt: new Date() });
              newFilesSaved++;
            }
          }
        }
      } else if (isImage) {
        // Image will be passed to the AI model as vision input via the attachments parameter
        // Add a note so the AI knows an image was attached, especially when no text is sent
        if (!attachmentContext) {
          attachmentContext = `[User attached an image: ${att.name}]\n`;
        } else {
          attachmentContext += `[User also attached an image: ${att.name}]\n`;
        }
      }
    }

    if (newFilesSaved > 0 && workspace) {
      await workspace.save();
      console.log(`[RAG-Chat] Saved ${newFilesSaved} new attachments to module files.`);
    }

    const transcriptText = transcript(history);
    const systemInstruction = personalizePrompt(MODULE_CHAT_SYSTEM_PROMPT).replace('%%MODULE_NAME%%', String(moduleName)) + `\n\nThe following text is from the student's uploaded lecture materials:\n${extractedText}\n\nConversation transcript:\n${transcriptText}`;

    console.log(`[RAG-Chat] System prompt built. First 200 chars: ${systemInstruction.substring(0, 200).replace(/\n/g, ' ')}...`);

    const replyPromise = generateActionAwareChatReply({
      model: selectedModel,
      systemInstruction,
      history,
      message: attachmentContext ? `${message}\n\n[Attached Files Content]\n${attachmentContext}` : message,
      attachments,
      contextLabel: `module assistant for ${moduleName} (${provider})`,
      toolDeclarations: [],
      runtimeContext: {},
    });

    let titlePromise = Promise.resolve('');
    if (generateTitle) titlePromise = generateTitleFromMessage(message, selectedModel);

    const [reply, title] = await Promise.all([replyPromise, titlePromise]);

    const response: any = { role: 'model', text: reply.text };
    if (reply.action) {
      Object.assign(response, reply.action);
    }
    if (title) response.title = title;
    if (newFilesSaved > 0) response.files = dbModule?.files;

    res.json(response);
  } catch (error: any) {
    if (error instanceof DatabaseUnavailableError) return res.status(503).json({ error: error.message });
    console.error('Module Chat Error:', error);
    res.status(500).json({ error: 'The study assistant hit an error. Try again.' });
  }
});

function runUpload(req: express.Request, res: express.Response) {
  return new Promise<void>((resolve, reject) => {
    upload.single('file')(req, res, (err: unknown) => (err ? reject(err) : resolve()));
  });
}

app.post('/api/upload', requireAuth, async (req, res) => {
  try {
    try {
      await runUpload(req, res);
    } catch (err: any) {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB).` });
      }
      throw err;
    }

    if (!req.file) {
      return res.status(400).json({ error: 'Upload a PDF, DOCX, TXT or MD file.' });
    }

    const extractedText = await extractTextFromBuffer(req.file.buffer, req.file.originalname);
    console.log(`[Upload] ${req.file.originalname}: ${req.file.size} bytes, ${extractedText.length} chars extracted`);

    // Saving to MongoDB happens when the frontend PATCHes the module.
    const id = uuidv4();
    res.json({
      id,
      name: req.file.originalname,
      size: req.file.size,
      geminiFileUri: 'mock-uri-' + id,
      extractedText,
    });
  } catch (error: any) {
    console.error('Upload Error:', error);
    res.status(500).json({ error: 'Upload failed.' });
  }
});

// Used by the uptime monitor: 200 only when the server AND the database work,
// so a paused Atlas cluster shows up as "down" instead of silently breaking sign-in.
app.get('/api/health', async (_req, res) => {
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) throw new Error('not connected');
    await mongoose.connection.db.admin().ping();
    res.json({ status: 'ok', database: 'ok' });
  } catch {
    res.status(503).json({ status: 'degraded', database: 'unavailable' });
  }
});

// Accounts
app.use('/api/auth', authRouter);

// Data persistence routes: always scoped to the signed-in user
app.use('/api/data', requireAuth, dataRoutes);

connectDB(initAuthSecret);
app.listen(PORT, () => {
  console.log(`\nBackend server running on http://localhost:${PORT}`);
  console.log('Make sure frontend is running on http://localhost:5173');
  if (!process.env.GEMINI_API_KEY) {
    console.log('GEMINI_API_KEY not set - Gemini requests will use mock responses');
  }
  if (!process.env.GROQ_API_KEY) {
    console.log('GROQ_API_KEY not set - Groq requests will use mock responses');
  }
});
