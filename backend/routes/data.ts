import express, { type Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import {
  DatabaseUnavailableError,
  EVENT_COLORS,
  MODULE_COLORS,
  getCurrentUserWorkspace,
  pickEventUpdates,
  pickModuleUpdates,
  pickTaskUpdates,
  sanitizeChatMessage,
  sanitizeTimetableEntries,
} from '../workspace.js';

// Every route here is mounted behind requireAuth (see server.ts), so
// getCurrentUserWorkspace() always returns the caller's own workspace.
const router = express.Router();

function fail(res: Response, error: unknown, message: string) {
  if (error instanceof DatabaseUnavailableError) {
    return res.status(503).json({ error: error.message });
  }
  console.error(`${message}:`, error);
  return res.status(500).json({ error: message });
}

// Tasks on the Academic page that belong to no particular module.
const ACADEMIC_GENERAL_ID = '__academic__';

function isKnownModuleId(workspace: any, moduleId: string) {
  return moduleId === ACADEMIC_GENERAL_ID || workspace.modules.some((m: any) => m.id === moduleId);
}

function validDate(value: string) {
  return !Number.isNaN(new Date(value).getTime());
}

function requiredString(value: unknown, max: number) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

// ===== MODULES =====
router.get('/modules', async (_req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    res.json(workspace.modules);
  } catch (error) {
    fail(res, error, 'Failed to fetch modules');
  }
});

router.post('/modules', async (req, res) => {
  try {
    const title = requiredString(req.body?.title, 200);
    const code = requiredString(req.body?.code, 50);
    if (!title || !code) return res.status(400).json({ error: 'Module title and code are required.' });

    const workspace = await getCurrentUserWorkspace();
    const module = {
      id: uuidv4(),
      title,
      code,
      color: MODULE_COLORS.includes(req.body?.color) ? req.body.color : 'blue',
      files: [],
      chatHistory: [],
      chatSessions: [],
    };

    workspace.modules.push(module as any);
    await workspace.save();
    res.json(workspace.modules[workspace.modules.length - 1]);
  } catch (error) {
    fail(res, error, 'Failed to create module');
  }
});

router.patch('/modules/:moduleId', async (req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    const target = workspace.modules.find((m: any) => m.id === req.params.moduleId);
    if (!target) return res.status(404).json({ error: 'Module not found' });

    Object.assign(target, pickModuleUpdates(req.body), { updatedAt: new Date() });
    await workspace.save();
    res.json(target);
  } catch (error) {
    fail(res, error, 'Failed to update module');
  }
});

router.delete('/modules/:moduleId', async (req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    const index = workspace.modules.findIndex((m: any) => m.id === req.params.moduleId);
    if (index > -1) {
      const moduleId = workspace.modules[index].id;
      workspace.modules.splice(index, 1);
      // The module's tasks and timetable slots go with it; otherwise they linger as orphans.
      workspace.tasks = workspace.tasks.filter((t: any) => t.moduleId !== moduleId) as any;
      workspace.timetableEntries = (workspace.timetableEntries ?? []).filter((e: any) => e.moduleId !== moduleId) as any;
      await workspace.save();
    }
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete module');
  }
});

// ===== TASKS =====
router.get('/tasks', async (_req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    res.json(workspace.tasks);
  } catch (error) {
    fail(res, error, 'Failed to fetch tasks');
  }
});

router.post('/tasks', async (req, res) => {
  try {
    const title = requiredString(req.body?.title, 500);
    if (!title) return res.status(400).json({ error: 'Task title is required.' });

    const workspace = await getCurrentUserWorkspace();
    const moduleId = typeof req.body?.moduleId === 'string' ? req.body.moduleId : undefined;
    if (moduleId && !isKnownModuleId(workspace, moduleId)) {
      return res.status(400).json({ error: 'Module not found.' });
    }

    const task = {
      id: uuidv4(),
      title,
      done: false,
      dueDate: typeof req.body?.dueDate === 'string' && req.body.dueDate ? req.body.dueDate.slice(0, 50) : undefined,
      moduleId,
    };

    workspace.tasks.push(task as any);
    await workspace.save();
    res.json(task);
  } catch (error) {
    fail(res, error, 'Failed to create task');
  }
});

router.patch('/tasks/:taskId', async (req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    const target = workspace.tasks.find((t: any) => t.id === req.params.taskId);
    if (!target) return res.status(404).json({ error: 'Task not found' });

    Object.assign(target, pickTaskUpdates(req.body), { updatedAt: new Date() });
    await workspace.save();
    res.json(target);
  } catch (error) {
    fail(res, error, 'Failed to update task');
  }
});

router.delete('/tasks/:taskId', async (req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    const index = workspace.tasks.findIndex((t: any) => t.id === req.params.taskId);
    if (index > -1) {
      workspace.tasks.splice(index, 1);
      await workspace.save();
    }
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete task');
  }
});

// ===== EVENTS =====
router.get('/events', async (_req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    res.json(workspace.events);
  } catch (error) {
    fail(res, error, 'Failed to fetch events');
  }
});

router.post('/events', async (req, res) => {
  try {
    const title = requiredString(req.body?.title, 500);
    const startTime = requiredString(req.body?.startTime, 50);
    const endTime = requiredString(req.body?.endTime, 50);
    if (!title || !startTime || !endTime) {
      return res.status(400).json({ error: 'Event title, start time and end time are required.' });
    }
    if (!validDate(startTime) || !validDate(endTime)) {
      return res.status(400).json({ error: 'Event times are not valid dates.' });
    }
    if (new Date(endTime) < new Date(startTime)) {
      return res.status(400).json({ error: 'An event cannot end before it starts.' });
    }

    const workspace = await getCurrentUserWorkspace();
    const event = {
      id: uuidv4(),
      title,
      startTime,
      endTime,
      color: EVENT_COLORS.includes(req.body?.color) ? req.body.color : 'blue',
      description: typeof req.body?.description === 'string' ? req.body.description.slice(0, 5000) : undefined,
      reminderMinutes: typeof req.body?.reminderMinutes === 'number' ? req.body.reminderMinutes : null,
    };

    workspace.events.push(event as any);
    await workspace.save();
    res.json(event);
  } catch (error) {
    fail(res, error, 'Failed to create event');
  }
});

router.patch('/events/:eventId', async (req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    const target = workspace.events.find((e: any) => e.id === req.params.eventId);
    if (!target) return res.status(404).json({ error: 'Event not found' });

    const updates = pickEventUpdates(req.body);
    const nextStart = String(updates.startTime ?? target.startTime);
    const nextEnd = String(updates.endTime ?? target.endTime);
    if (!validDate(nextStart) || !validDate(nextEnd)) {
      return res.status(400).json({ error: 'Event times are not valid dates.' });
    }
    if (new Date(nextEnd) < new Date(nextStart)) {
      return res.status(400).json({ error: 'An event cannot end before it starts.' });
    }
    Object.assign(target, updates);
    await workspace.save();
    res.json(target);
  } catch (error) {
    fail(res, error, 'Failed to update event');
  }
});

router.delete('/events/:eventId', async (req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    const index = workspace.events.findIndex((e: any) => e.id === req.params.eventId);
    if (index > -1) {
      workspace.events.splice(index, 1);
      await workspace.save();
    }
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to delete event');
  }
});

// ===== TIMETABLE =====
router.get('/timetable', async (_req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    res.json({ timetableEntries: workspace.timetableEntries ?? [] });
  } catch (error) {
    fail(res, error, 'Failed to fetch timetable');
  }
});

/** Replaces the whole timetable (it is small, and the client always has all of it). */
router.put('/timetable', async (req, res) => {
  try {
    const entries = sanitizeTimetableEntries(req.body?.timetableEntries);
    if (!entries) return res.status(400).json({ error: 'timetableEntries must be a list.' });
    const workspace = await getCurrentUserWorkspace();
    const moduleIds = new Set(workspace.modules.map((m: any) => m.id));
    workspace.timetableEntries = entries.filter((e) => moduleIds.has(e.moduleId)) as any;
    await workspace.save();
    res.json({ timetableEntries: workspace.timetableEntries });
  } catch (error) {
    fail(res, error, 'Failed to save timetable');
  }
});

// ===== NOTIFICATION READ STATE =====
router.get('/notifications/read', async (_req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    const readNotificationIds = (workspace.readNotificationIds ?? []).filter((v: unknown) => typeof v === 'string');
    res.json({ readNotificationIds });
  } catch (error) {
    fail(res, error, 'Failed to fetch notification read state');
  }
});

router.put('/notifications/read', async (req, res) => {
  try {
    const incoming: unknown[] = Array.isArray(req.body?.readNotificationIds) ? req.body.readNotificationIds : [];
    const readNotificationIds = Array.from(
      new Set(incoming.filter((v): v is string => typeof v === 'string').map((v) => v.slice(0, 200)))
    ).slice(-5000);
    const workspace = await getCurrentUserWorkspace();
    workspace.readNotificationIds = readNotificationIds as any;
    await workspace.save();
    res.json({ success: true, readNotificationIds });
  } catch (error) {
    fail(res, error, 'Failed to save notification read state');
  }
});

// ===== GLOBAL CHAT =====
router.get('/chat/global', async (_req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    res.json(workspace.globalChat?.messages || []);
  } catch (error) {
    fail(res, error, 'Failed to fetch global chat');
  }
});

router.post('/chat/global/message', async (req, res) => {
  try {
    const message = sanitizeChatMessage(req.body);
    if (!message) return res.status(400).json({ error: 'Invalid message.' });

    const workspace = await getCurrentUserWorkspace();
    if (!workspace.globalChat) {
      workspace.globalChat = { id: uuidv4(), messages: [] } as any;
    }
    workspace.globalChat!.messages.push(message as any);
    await workspace.save();
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to save message');
  }
});

// ===== MODULE CHAT =====
router.post('/chat/module/:moduleId/message', async (req, res) => {
  try {
    const message = sanitizeChatMessage(req.body);
    if (!message) return res.status(400).json({ error: 'Invalid message.' });

    const workspace = await getCurrentUserWorkspace();
    const target = workspace.modules.find((m: any) => m.id === req.params.moduleId);
    if (!target) return res.status(404).json({ error: 'Module not found' });

    target.chatHistory.push(message as any);
    await workspace.save();
    res.json({ success: true });
  } catch (error) {
    fail(res, error, 'Failed to save message');
  }
});

// ===== FULL WORKSPACE STATE =====
router.get('/workspace', async (_req, res) => {
  try {
    const workspace = await getCurrentUserWorkspace();
    res.json({
      modules: workspace.modules,
      tasks: workspace.tasks,
      events: workspace.events,
      timetableEntries: workspace.timetableEntries ?? [],
      readNotificationIds: workspace.readNotificationIds ?? [],
      globalChatHistory: workspace.globalChat?.messages || [],
    });
  } catch (error) {
    fail(res, error, 'Failed to fetch workspace');
  }
});

export default router;
