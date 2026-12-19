import { useState, useEffect } from 'react';
import { AppState, Module, Task, Event, ChatMessage, TimetableEntry } from './types';
import { apiFetch } from './lib/api';
import { v4 as uuidv4 } from 'uuid';

/** The server's error message, or a fallback. */
async function errorFrom(response: Response, fallback: string) {
  try {
    const data = await response.json();
    if (typeof data?.error === 'string' && data.error) return data.error;
  } catch {
    // not JSON
  }
  return fallback;
}

const DEFAULT_STATE: AppState = {
  modules: [],
  tasks: [],
  events: [],
  globalChatHistory: []
};

export function useAppStore() {
  const [state, setState] = useState<AppState>(DEFAULT_STATE);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The timetable as the server had it on the first successful load (null until then).
  const [serverTimetable, setServerTimetable] = useState<TimetableEntry[] | null>(null);
  const [hasLoaded, setHasLoaded] = useState(false);

  const refreshWorkspace = async () => {
    try {
      const response = await apiFetch(`/api/data/workspace`);
      if (!response.ok) throw new Error('Could not load your workspace.');
      const data = await response.json();
      setState({
        modules: data.modules || [],
        tasks: data.tasks || [],
        events: data.events || [],
        globalChatHistory: data.globalChatHistory || []
      });
      setServerTimetable((current) => current ?? (Array.isArray(data.timetableEntries) ? data.timetableEntries : []));
      setHasLoaded(true);
      setError(null);
    } catch (err) {
      console.error('Error loading workspace:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setIsLoading(false);
    }
  };

  // Load initial state from backend
  useEffect(() => {
    refreshWorkspace();
  }, []);

  const updateState = (updates: Partial<AppState> | ((prev: AppState) => AppState)) => {
    setState(prev => typeof updates === 'function' ? updates(prev) : { ...prev, ...updates });
  };

  const addModule = async (title: string, code: string, color: Module['color']) => {
    try {
      const response = await apiFetch(`/api/data/modules`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, code, color })
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not create module.'));
      const newModule = await response.json();
      updateState(prev => ({
        ...prev,
        modules: [...prev.modules, newModule]
      }));
    } catch (err) {
      console.error('Error adding module:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const removeModule = async (moduleId: string) => {
    try {
      const response = await apiFetch(`/api/data/modules/${moduleId}`, {
        method: 'DELETE'
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not delete module.'));
      updateState(prev => ({
        ...prev,
        modules: prev.modules.filter(m => m.id !== moduleId),
        tasks: prev.tasks.filter(t => t.moduleId !== moduleId)
      }));
    } catch (err) {
      console.error('Error removing module:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const updateModule = async (moduleId: string, updates: Partial<Module>) => {
    try {
      const response = await apiFetch(`/api/data/modules/${moduleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not update module.'));
      const updated = await response.json();
      updateState(prev => ({
        ...prev,
        modules: prev.modules.map(m => m.id === moduleId ? updated : m)
      }));
    } catch (err) {
      console.error('Error updating module:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const addTask = async (title: string, dueDate?: string, moduleId?: string) => {
    try {
      const response = await apiFetch(`/api/data/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, dueDate, moduleId })
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not create task.'));
      const newTask = await response.json();
      updateState(prev => ({
        ...prev,
        tasks: [...prev.tasks, newTask]
      }));
    } catch (err) {
      console.error('Error adding task:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const toggleTask = async (taskId: string) => {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return;
    try {
      const response = await apiFetch(`/api/data/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ done: !task.done })
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not update task.'));
      updateState(prev => ({
        ...prev,
        tasks: prev.tasks.map(t => t.id === taskId ? { ...t, done: !t.done } : t)
      }));
    } catch (err) {
      console.error('Error toggling task:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const removeTask = async (taskId: string) => {
    try {
      const response = await apiFetch(`/api/data/tasks/${taskId}`, {
        method: 'DELETE'
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not delete task.'));
      updateState(prev => ({
        ...prev,
        tasks: prev.tasks.filter(t => t.id !== taskId)
      }));
    } catch (err) {
      console.error('Error removing task:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const updateTask = async (taskId: string, updates: Partial<Task>) => {
    try {
      const response = await apiFetch(`/api/data/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not update task.'));
      const updated = await response.json();
      updateState(prev => ({
        ...prev,
        tasks: prev.tasks.map(t => t.id === taskId ? updated : t)
      }));
    } catch (err) {
      console.error('Error updating task:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const addEvent = async (title: string, startTime: string, endTime: string, color: Event['color'] = 'blue', description?: string, reminderMinutes?: number | null) => {
    try {
      const response = await apiFetch(`/api/data/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, startTime, endTime, color, description, reminderMinutes })
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not create event.'));
      const newEvent = await response.json();
      updateState(prev => ({
        ...prev,
        events: [...prev.events, newEvent]
      }));
    } catch (err) {
      console.error('Error adding event:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const removeEvent = async (eventId: string) => {
    try {
      const response = await apiFetch(`/api/data/events/${eventId}`, {
        method: 'DELETE'
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not delete event.'));
      updateState(prev => ({
        ...prev,
        events: prev.events.filter(e => e.id !== eventId)
      }));
    } catch (err) {
      console.error('Error deleting event:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const updateEvent = async (eventId: string, updates: Partial<Event>) => {
    try {
      const response = await apiFetch(`/api/data/events/${eventId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not update event.'));
      const updated = await response.json();
      updateState(prev => ({
        ...prev,
        events: prev.events.map(e => e.id === eventId ? updated : e)
      }));
    } catch (err) {
      console.error('Error updating event:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const saveGlobalChatMessage = async (message: ChatMessage) => {
    try {
      const response = await apiFetch(`/api/data/chat/global/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      });
      if (!response.ok) console.error('Global chat message was not saved:', response.status);
      updateState(prev => ({
        ...prev,
        globalChatHistory: [...prev.globalChatHistory, message]
      }));
    } catch (err) {
      console.error('Error saving global chat message:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const saveModuleChatMessage = async (moduleId: string, role: 'user' | 'model', text: string) => {
    try {
      const timestamp = new Date().toISOString();
      const id = uuidv4();
      await apiFetch(`/api/data/chat/module/${moduleId}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, role, text, timestamp })
      });
      updateState(prev => ({
        ...prev,
        modules: prev.modules.map(m => m.id === moduleId 
          ? { ...m, chatHistory: [...m.chatHistory, { id, role, text, timestamp }] }
          : m
        )
      }));
    } catch (err) {
      console.error('Error saving module chat message:', err);
      setError(err instanceof TypeError ? 'Could not reach the server. Check your connection.' : err instanceof Error ? err.message : 'Something went wrong.');
    }
  };

  const clearError = () => setError(null);

  return {
    state,
    isLoading,
    hasLoaded,
    error,
    clearError,
    serverTimetable,
    updateState,

    // modules
    addModule,
    removeModule,
    updateModule,

    // tasks
    addTask,
    toggleTask,
    removeTask,
    updateTask,

    // events
    addEvent,
    updateEvent,
    removeEvent,

    // chat
    saveGlobalChatMessage,
    saveModuleChatMessage,
    refreshWorkspace,
  };
}
