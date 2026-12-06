import { NextResponse } from 'next/server';
import { readJSON, writeJSON } from '../../../server/db';
import type { Task } from '@/lib/types';

export const runtime = "nodejs";
const FILENAME = 'tasks.json';

export async function GET() {
  const tasks = readJSON<Task[]>(FILENAME, []);
  return NextResponse.json(tasks);
}

export async function POST(request: Request) {
  const task = (await request.json()) as Partial<Task>;
  const tasks = readJSON<Task[]>(FILENAME, []);
  const newTask: Task = {
    title: task.title || "Untitled Task",
    priority: task.priority || "medium",
    ...task,
    id: task.id || Date.now().toString(),
    status: task.status || 'want_to_do',
  };
  tasks.push(newTask);
  writeJSON(FILENAME, tasks);
  return NextResponse.json(newTask);
}

export async function PUT(request: Request) {
  const updatedTask = (await request.json()) as Task;
  let tasks = readJSON<Task[]>(FILENAME, []);
  tasks = tasks.map((t) => t.id === updatedTask.id ? updatedTask : t);
  writeJSON(FILENAME, tasks);
  return NextResponse.json(updatedTask);
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  let tasks = readJSON<Task[]>(FILENAME, []);
  tasks = tasks.filter((t) => t.id !== id);
  writeJSON(FILENAME, tasks);
  return NextResponse.json({ success: true });
}
