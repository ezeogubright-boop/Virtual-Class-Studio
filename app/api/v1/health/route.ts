// app/api/v1/health/route.ts
import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    return NextResponse.json({
      ok: true,
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Healthcheck error:', error);
    return NextResponse.json(
      { ok: false, database: 'error', timestamp: new Date().toISOString() },
      { status: 500 }
    );
  }
}
