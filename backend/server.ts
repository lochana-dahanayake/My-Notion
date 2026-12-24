import express from 'express';
import path from 'path';
import multer from 'multer';
import cors from 'cors';
import { GoogleGenAI, type Content, type FunctionDeclaration, type Part } from '@google/genai';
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

// Keep in sync with frontend/src/lib/models.ts. Order = fallback order.
const MODEL_PROVIDERS = {
  'gemini-3.5-flash-lite': 'gemini',
  'openai/gpt-oss-120b': 'groq',
  'gemini-4-helium': 'gemini',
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

// Not the Groq model: its free tier (8,000 tokens a minute) is too small for
// requests that need several tool calls.
const DEFAULT_MODEL: SupportedModel = 'gemini-3.5-flash-lite';

// Ids that older copies of the frontend may still send.
const RETIRED_MODELS: Record<string, SupportedModel> = {
  'llama-3.3-70b-versatile': 'gemini-3.5-flash-lite',
  'gemini-2.5-flash': 'gemini-3.5-flash-lite',
  'gemini-3.1-pro': 'gemini-4-helium',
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
  actions: ChatAction[];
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
    description: 'Delete one task by its title, or every task when deleteAll is true.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title of the task to delete. Leave out when deleteAll is true.' },
        deleteAll: { type: 'boolean', description: 'Only true when the user clearly asked to delete all tasks' },
      },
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
        dayOfWeek: { type: 'number', minimum: 0, maximum: 6, description: '0 is Sunday, 6 is Saturday' },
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
        dayOfWeek: { type: 'number', minimum: 0, maximum: 6, description: '0 is Sunday, 6 is Saturday' },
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
        dayOfWeek: { type: 'number', minimum: 0, maximum: 6, description: '0 is Sunday, 6 is Saturday' },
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
        theme: { type: 'string', enum: [...AVAILABLE_THEME_IDS] },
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
  const requested = typeof model === 'string' ? model.trim() : '';
  if (requested in MODEL_PROVIDERS) return requested as SupportedModel;

  const replacement = RETIRED_MODELS[requested] ?? DEFAULT_MODEL;
  console.warn(`[AI] model "${requested}" is not available; using ${replacement}`);
  return replacement;
}

function isImage(attachment: any) {
  return String(attachment?.type ?? '').startsWith('image/') && typeof attachment?.data === 'string';
}

function formatTaskDueDate(value?: string | null) {
  if (!value) return 'no due date';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: date.getHours() || date.getMinutes() ? '2-digit' as const : undefined, minute: date.getHours() || date.getMinutes() ? '2-digit' as const : undefined });
}

const MAX_TOOL_ROUNDS = 6;

type ModelRunParams = {
  model: SupportedModel;
  systemInstruction: string;
  history: any[];
  message: string;
  attachments: any[];
  toolDeclarations: FunctionDeclaration[];
  runtimeContext: ChatRuntimeContext;
};

/** Runs the model's tool calls for one chat turn and remembers what they did. */
function createToolSession(runtimeContext: ChatRuntimeContext) {
  const actions: ChatAction[] = [];
  const summaries: string[] = [];

  return {
    async run(name: string, args: Record<string, unknown>) {
      let result: any;
      try {
        result = await executeChatTool(name, args, runtimeContext);
      } catch (error: any) {
        console.error(`[AI] tool ${name} failed:`, error?.message ?? error);
        result = { response: { error: error instanceof Error ? error.message : 'Tool execution failed.' } };
      }
      if (result.action) actions.push(result.action as ChatAction);
      summaries.push(formatToolResponse(name, result.response));
      return result.response;
    },
    get used() {
      return summaries.length > 0;
    },
    reply(text: string): ChatReply {
      return { text, actions };
    },
    /** Used when tools ran but the model never wrote a closing answer. */
    summary(): ChatReply {
      return {
        text: `${summaries.join('\n')}\n\nI got cut off after that, so check that nothing is missing.`,
        actions,
      };
    },
  };
}

function buildGeminiContents(history: any[], message: string, attachments: any[]): Content[] {
  const toParts = (text: unknown, files: any[] = []): Part[] => {
    const parts: Part[] = files.filter(isImage).map((file) => ({
      inlineData: { mimeType: file.type, data: file.data.split(',')[1] || file.data },
    }));
    if (text) parts.unshift({ text: String(text) });
    return parts;
  };

  return [
    ...history.map((msg) => ({ role: msg.role === 'user' ? 'user' : 'model', parts: toParts(msg.text, msg.attachments ?? []) })),
    { role: 'user', parts: toParts(message, attachments) },
  ].filter((content) => content.parts.length > 0);
}

async function runGemini(params: ModelRunParams): Promise<ChatReply> {
  const client = getGeminiClient();
  if (!client) throw new Error('GEMINI_API_KEY is not set.');

  const contents = buildGeminiContents(params.history, params.message, params.attachments);
  const tools = createToolSession(params.runtimeContext);

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const response = await client.models.generateContent({
        model: params.model,
        contents,
        config: {
          systemInstruction: params.systemInstruction,
          httpOptions: { timeout: 45_000 },
          ...(params.toolDeclarations.length > 0 ? { tools: [{ functionDeclarations: params.toolDeclarations }] } : {}),
        },
      });

      const functionCalls = response.functionCalls ?? [];
      const modelContent = response.candidates?.[0]?.content;
      if (functionCalls.length === 0 || !modelContent) {
        const text = response.text?.trim();
        if (text) return tools.reply(text);
        break;
      }

      const responseParts: Part[] = [];
      for (const call of functionCalls) {
        const name = call.name ?? '';
        responseParts.push({ functionResponse: { id: call.id, name, response: await tools.run(name, call.args ?? {}) } });
      }

      // Send the model's turn back untouched: Gemini 3+ rejects the request
      // when the thoughtSignature on its function calls is missing.
      contents.push(modelContent, { role: 'user', parts: responseParts });
    }
  } catch (error) {
    // Once a tool has changed something, never let another model repeat it.
    if (!tools.used) throw error;
    console.error('[Gemini] failed after running tools:', error);
  }

  if (tools.used) return tools.summary();
  throw new Error('Gemini returned an empty answer.');
}

async function runGroq(params: ModelRunParams): Promise<ChatReply> {
  const client = getGroqClient();
  if (!client) throw new Error('GROQ_API_KEY is not set.');

  // The Groq model is text-only, so images are left out (see modelsToTry).
  const messages: any[] = [
    { role: 'system', content: params.systemInstruction },
    ...params.history
      .filter((msg) => msg.text)
      .map((msg) => ({ role: msg.role === 'user' ? 'user' : 'assistant', content: String(msg.text) })),
    { role: 'user', content: params.message },
  ];
  const toolOptions = params.toolDeclarations.length > 0
    ? {
        tools: params.toolDeclarations.map((declaration) => ({
          type: 'function' as const,
          function: {
            name: declaration.name ?? '',
            description: declaration.description,
            parameters: declaration.parametersJsonSchema as any,
          },
        })),
      }
    : {};
  const tools = createToolSession(params.runtimeContext);

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const response = await client.chat.completions.create(
        {
          model: params.model,
          messages,
          ...toolOptions,
          reasoning_effort: 'low',
          max_completion_tokens: 2048,
          temperature: 0.6,
        },
        // No SDK retries: switching to the next model is faster than waiting.
        { timeout: 30_000, maxRetries: 0 }
      );

      const reply = response.choices[0]?.message;
      const toolCalls = reply?.tool_calls ?? [];
      if (toolCalls.length === 0) {
        const text = reply?.content?.trim();
        if (text) return tools.reply(text);
        break;
      }

      messages.push({ role: 'assistant', content: reply.content ?? '', tool_calls: toolCalls });
      for (const call of toolCalls) {
        let args: Record<string, unknown> | null = null;
        try {
          args = JSON.parse(call.function.arguments || '{}') ?? {};
        } catch {
          // Reported to the model below so it can try again.
        }
        const result = args ? await tools.run(call.function.name, args) : { error: 'The arguments were not valid JSON.' };
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }
  } catch (error) {
    if (!tools.used) throw error;
    console.error('[Groq] failed after running tools:', error);
  }

  if (tools.used) return tools.summary();
  throw new Error('Groq returned an empty answer.');
}

function formatToolResponse(name: string, response: any) {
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

function aggregateExtractedText(files: any[], limit: number = 8000): string {
  let combined = '';
  for (const file of files) {
    if (file.extractedText) {
      combined += `--- Content from ${file.name} ---\n${file.extractedText}\n\n`;
    }
  }
  return combined.length > limit ? combined.substring(0, limit) + '...' : combined;
}

/** The chosen model first, then the others as backups. */
function modelsToTry(selected: SupportedModel, hasImages: boolean): SupportedModel[] {
  const all = Object.keys(MODEL_PROVIDERS) as SupportedModel[];
  return [selected, ...all.filter((model) => model !== selected)]
    // Groq's model cannot read images.
    .filter((model) => !hasImages || MODEL_PROVIDERS[model] === 'gemini')
    .filter((model) => process.env[MODEL_PROVIDERS[model] === 'gemini' ? 'GEMINI_API_KEY' : 'GROQ_API_KEY']);
}

class AIUnavailableError extends Error {}

async function generateChatReply(params: {
  model: SupportedModel;
  systemInstruction: string;
  history: any[];
  message: string;
  attachments?: any[];
  toolDeclarations?: FunctionDeclaration[];
  runtimeContext?: ChatRuntimeContext;
}): Promise<ChatReply> {
  const attachments = params.attachments ?? [];
  const candidates = modelsToTry(params.model, attachments.some(isImage));
  if (candidates.length === 0) {
    throw new AIUnavailableError('No AI model is set up for this request. Check GROQ_API_KEY and GEMINI_API_KEY on the server.');
  }

  for (const model of candidates) {
    try {
      const run = MODEL_PROVIDERS[model] === 'gemini' ? runGemini : runGroq;
      return await run({
        model,
        systemInstruction: params.systemInstruction,
        history: Array.isArray(params.history) ? params.history : [],
        message: params.message,
        attachments,
        toolDeclarations: params.toolDeclarations ?? [],
        runtimeContext: params.runtimeContext ?? {},
      });
    } catch (error: any) {
      if (error instanceof DatabaseUnavailableError) throw error;
      console.error(`[AI] ${model} failed (${error?.status ?? 'no status'}):`, error?.message ?? error);
    }
  }

  throw new AIUnavailableError('All AI models are busy or out of quota right now. Try again in a minute.');
}

/** `action` is the first one, for older frontends; `actions` has them all. */
function actionFields(reply: ChatReply) {
  // Refreshes go first so new modules exist before timetable slots use them.
  const isRefresh = (action: ChatAction) => action.action === 'refresh_workspace';
  const refresh = reply.actions.find(isRefresh);
  const actions = [...(refresh ? [refresh] : []), ...reply.actions.filter((action) => !isRefresh(action))];
  return actions.length > 0 ? { ...actions[0], actions } : {};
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
    const { message = '', history = [], context, model = DEFAULT_MODEL } = req.body;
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
    const systemInstruction = personalizePrompt(GLOBAL_CHAT_SYSTEM_PROMPT) + `\n\nCurrent date/time (server): ${now.toUTCString()}\nThe user's own local time is localTime in the app context: use it for "today" and "tomorrow".\nOnly say you created, changed or deleted something after the matching tool call succeeded. If it returned an error, tell the user.\n\nApp context:\n${JSON.stringify(context, null, 2)}\n\nExtracted text from student materials:\n${allExtractedText}`;

    const reply = await generateChatReply({
      model: selectedModel,
      systemInstruction,
      history,
      message: attachmentContext ? `${message}\n\n[Attached Files Content]\n${attachmentContext}` : message,
      attachments,
      toolDeclarations: CHAT_TOOL_DECLARATIONS,
      runtimeContext,
    });

    res.json({
      role: 'model',
      text: reply.text,
      ...actionFields(reply),
    });
  } catch (error: any) {
    if (error instanceof DatabaseUnavailableError || error instanceof AIUnavailableError) {
      return res.status(503).json({ error: error.message });
    }
    console.error('Global Chat Error:', error);
    res.status(500).json({ error: 'The assistant hit an error. Try again.' });
  }
});

async function generateTitleFromMessage(message: string, model: SupportedModel): Promise<string> {
  const systemInstruction = "Generate a very short, 2-5 word title for a chat session based on the user's first message. Return ONLY the title text, no quotes or punctuation.";
  try {
    const { text: title } = await generateChatReply({
      model,
      systemInstruction,
      history: [],
      message,
    });
    return title.replace(/["'""'“”]/g, '').trim();
  } catch (error) {
    return 'New Chat';
  }
}

app.post('/api/chat/module', requireAuth, async (req, res) => {
  try {
    const { message = '', moduleId, moduleName = 'this module', files, history = [], model = DEFAULT_MODEL, generateTitle = false } = req.body;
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

    const systemInstruction = personalizePrompt(MODULE_CHAT_SYSTEM_PROMPT).replace('%%MODULE_NAME%%', String(moduleName)) + `\n\nThe following text is from the student's uploaded lecture materials:\n${extractedText}`;

    console.log(`[RAG-Chat] System prompt built. First 200 chars: ${systemInstruction.substring(0, 200).replace(/\n/g, ' ')}...`);

    const replyPromise = generateChatReply({
      model: selectedModel,
      systemInstruction,
      history,
      message: attachmentContext ? `${message}\n\n[Attached Files Content]\n${attachmentContext}` : message,
      attachments,
      toolDeclarations: [],
      runtimeContext: {},
    });

    let titlePromise = Promise.resolve('');
    if (generateTitle) titlePromise = generateTitleFromMessage(message, selectedModel);

    const [reply, title] = await Promise.all([replyPromise, titlePromise]);

    const response: any = { role: 'model', text: reply.text, ...actionFields(reply) };
    if (title) response.title = title;
    if (newFilesSaved > 0) response.files = dbModule?.files;

    res.json(response);
  } catch (error: any) {
    if (error instanceof DatabaseUnavailableError || error instanceof AIUnavailableError) {
      return res.status(503).json({ error: error.message });
    }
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
    console.log('GEMINI_API_KEY not set - Gemini models and image questions are unavailable');
  }
  if (!process.env.GROQ_API_KEY) {
    console.log('GROQ_API_KEY not set - the Groq model is unavailable');
  }
});
