import { NextResponse } from 'next/server';
import { readJSON, writeJSON } from '../../../server/db';
import type { Subject } from '@/lib/types';

const FILENAME = 'attendance.json';
export const runtime = "nodejs";
export async function GET() {
  const subjects = readJSON<Subject[]>(FILENAME, []);
  return NextResponse.json(subjects);
}

export async function POST(request: Request) {
  const subject = (await request.json()) as Partial<Subject>;
  const subjects = readJSON<Subject[]>(FILENAME, []);
  const newSubject: Subject = {
    name: subject.name || "Untitled Subject",
    ...subject,
    id: Date.now().toString(),
    attended: 0,
    total: 0,
  };
  subjects.push(newSubject);
  writeJSON(FILENAME, subjects);
  return NextResponse.json(newSubject);
}

export async function PUT(request: Request) {
  const updatedSubject = (await request.json()) as Subject;
  let subjects = readJSON<Subject[]>(FILENAME, []);
  subjects = subjects.map((s) => s.id === updatedSubject.id ? updatedSubject : s);
  writeJSON(FILENAME, subjects);
  return NextResponse.json(updatedSubject);
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id');
  let subjects = readJSON<Subject[]>(FILENAME, []);
  subjects = subjects.filter((s) => s.id !== id);
  writeJSON(FILENAME, subjects);
  return NextResponse.json({ success: true });
}
