// src/db/seed-defaults.ts
import { asc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  boardStates,
  projectFiles,
  projects,
  questionPermissions,
  subscriptionPlans,
} from './schema.ts';

export const DEFAULT_PROJECT_FILES: Record<string, Array<{ path: string; name: string; language: string; content: string }>> = {
  web: [
    {
      path: 'index.html',
      name: 'index.html',
      language: 'html',
      content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Interactive Class Demo</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="studio-card">
    <p class="eyebrow">Live Lesson Workspace</p>
    <h1>Reactive State &amp; DOM Architecture</h1>
    <p class="subtitle">Edit HTML, CSS, or JavaScript in the instructor editor to watch every student preview update automatically.</p>
    <div class="counter-row">
      <button id="decrement">-</button>
      <span id="count">0</span>
      <button id="increment">+</button>
    </div>
    <p id="status" class="status-line">Ready for live coding demonstration.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
    },
    {
      path: 'styles.css',
      name: 'styles.css',
      language: 'css',
      content: `* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: system-ui, -apple-system, sans-serif;
  background: #0e0f13;
  color: #f5f5f7;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
}

.studio-card {
  width: 100%;
  max-width: 480px;
  background: #14151b;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  padding: 28px;
}

.eyebrow {
  font-size: 12px;
  color: #8b7cff;
  margin-bottom: 8px;
  font-weight: 600;
}

h1 {
  font-size: 22px;
  margin-bottom: 10px;
  line-height: 1.3;
}

.subtitle {
  font-size: 14px;
  color: #a0a1ad;
  line-height: 1.6;
  margin-bottom: 24px;
}

.counter-row {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 16px;
}

button {
  background: #8b7cff;
  color: #0e0f13;
  border: none;
  border-radius: 8px;
  width: 40px;
  height: 40px;
  font-size: 18px;
  font-weight: 700;
  cursor: pointer;
}

button:hover {
  background: #9f93ff;
}

#count {
  font-size: 24px;
  font-weight: 700;
  min-width: 40px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.status-line {
  font-size: 13px;
  color: #35c98a;
}`,
    },
    {
      path: 'app.js',
      name: 'app.js',
      language: 'javascript',
      content: `const countEl = document.getElementById('count');
const statusEl = document.getElementById('status');
let count = 0;

function render() {
  countEl.textContent = String(count);
  statusEl.textContent = \`State synchronized: count = \${count}\`;
  console.log('State updated:', { count });
}

document.getElementById('increment').addEventListener('click', () => {
  count += 1;
  render();
});

document.getElementById('decrement').addEventListener('click', () => {
  count -= 1;
  render();
});
`,
    },
    {
      path: 'README.md',
      name: 'README.md',
      language: 'markdown',
      content: `# Virtual Class Studio Lesson\n\nWelcome! Follow along in real time as we build interactive web components.\n\n- Edit \`index.html\`, \`styles.css\`, or \`app.js\`\n- Click **Run** to execute isolated server scripts or view the live HTML/CSS/JS preview.\n`,
    },
  ],
  python: [
    {
      path: 'main.py',
      name: 'main.py',
      language: 'python',
      content: `from dataclasses import dataclass

@dataclass
class LessonNode:
    topic: str
    complexity: str

def build_curriculum():
    modules = [
        LessonNode("Binary Search Trees", "O(log n)"),
        LessonNode("Dynamic Programming", "O(n * m)"),
        LessonNode("Graph Traversal (BFS)", "O(V + E)"),
    ]
    for idx, mod in enumerate(modules, start=1):
        print(f"{idx}. {mod.topic} -> Time: {mod.complexity}")

if __name__ == "__main__":
    build_curriculum()
`,
    },
    {
      path: 'README.md',
      name: 'README.md',
      language: 'markdown',
      content: `# Python Live Coding Session\n\nClick **Run** in the toolbar to execute \`main.py\` inside the isolated execution sandbox.\n`,
    },
  ],
};

declare global {
  var _vcsInitializedWorkspaces: Set<number> | undefined;
}

function getInitializedSet(): Set<number> {
  if (!global._vcsInitializedWorkspaces) {
    global._vcsInitializedWorkspaces = new Set();
  }
  return global._vcsInitializedWorkspaces;
}

export function invalidateWorkspaceInitCache(classroomId: number) {
  getInitializedSet().delete(classroomId);
}

export async function initializeClassroomWorkspace(classroomId: number, title: string, language: string) {
  const initSet = getInitializedSet();
  if (initSet.has(classroomId)) return null;

  const existing = await db
    .select()
    .from(projects)
    .where(eq(projects.classroomId, classroomId))
    .limit(1);

  if (existing.length > 0) {
    initSet.add(classroomId);
    return existing[0];
  }

  const isPython = language.toLowerCase().includes('python');
  const starterKey = isPython ? 'python' : 'web';
  const starterFiles = DEFAULT_PROJECT_FILES[starterKey];

  const [project] = await db
    .insert(projects)
    .values({
      classroomId,
      name: title,
      framework: starterKey,
      activeFilePath: starterFiles[0].path,
    })
    .returning();

  await db.insert(projectFiles).values(
    starterFiles.map((f) => ({
      projectId: project.id,
      path: f.path,
      name: f.name,
      isFolder: false,
      parentPath: '',
      language: f.language,
      content: f.content,
    }))
  );

  await db
    .insert(boardStates)
    .values({
      classroomId,
      currentPage: 1,
      totalPages: 1,
      zoomLevel: 100,
      fitMode: 'contain',
      videoTimeSeconds: 0,
      videoPlaying: false,
    })
    .onConflictDoNothing();

  await db
    .insert(questionPermissions)
    .values({
      classroomId,
      writtenEnabled: true,
      voiceEnabled: true,
      windowMode: 'open',
      durationSeconds: 300,
      allowedUserIds: [],
      historyJson: [
        {
          mode: 'open',
          written: true,
          voice: true,
          timestamp: new Date().toISOString(),
        },
      ],
    })
    .onConflictDoNothing();

  initSet.add(classroomId);
  return project;
}

let plansSeededPromise: Promise<void> | null = null;
let cachedPlans: Array<typeof subscriptionPlans.$inferSelect> | null = null;
let cachedPlansExpiresAt = 0;

export function invalidateSubscriptionPlansCache() {
  cachedPlans = null;
  cachedPlansExpiresAt = 0;
}

export async function getCachedSubscriptionPlans() {
  if (process.env.NEXT_PHASE === 'phase-production-build' || !process.env.SQL_HOST) {
    return [];
  }
  const now = Date.now();
  if (cachedPlans && now < cachedPlansExpiresAt) {
    return cachedPlans;
  }
  await ensurePlansSeeded();
  const rows = await db
    .select()
    .from(subscriptionPlans)
    .orderBy(asc(subscriptionPlans.priceMonthlyCents));
  cachedPlans = rows;
  cachedPlansExpiresAt = now + 60_000;
  return rows;
}

export async function ensurePlansSeeded() {
  if (plansSeededPromise) return plansSeededPromise;
  plansSeededPromise = (async () => {
    const existing = await db.select().from(subscriptionPlans).limit(1);
    if (existing.length > 0) return;

    await db
    .insert(subscriptionPlans)
    .values([
      {
        slug: 'free',
        name: 'Free',
        tagline: 'For solo instructors running small study groups',
        priceMonthlyCents: 0,
        priceAnnualCents: 0,
        currency: 'USD',
        maxStudentsPerClassroom: 10,
        maxActiveClassrooms: 2,
        maxSimultaneousSessions: 1,
        storageLimitMb: 100,
        maxUploadSizeMb: 10,
        maxInstructors: 1,
        features: [
          'Up to 10 students per classroom',
          'Monaco coding workspace & live preview',
          'Real-time code & cursor sync',
          'Written questions & basic resources',
          '100 MB classroom storage',
        ],
        isActive: true,
      },
      {
        slug: 'starter',
        name: 'Starter',
        tagline: 'For independent coding educators and cohorts',
        priceMonthlyCents: 2000,
        priceAnnualCents: 19200,
        currency: 'USD',
        maxStudentsPerClassroom: 35,
        maxActiveClassrooms: 10,
        maxSimultaneousSessions: 2,
        storageLimitMb: 2048,
        maxUploadSizeMb: 50,
        maxInstructors: 1,
        features: [
          'Configurable student capacity (default 35)',
          'Live WebRTC/LiveKit classroom audio & video',
          'PDF, image, video & GIF teaching board',
          'Voice-note questions & permission timers',
          '2 GB classroom resource storage',
        ],
        isActive: true,
      },
      {
        slug: 'professional',
        name: 'Professional',
        tagline: 'For bootcamps, labs, and multi-track academies',
        priceMonthlyCents: 10000,
        priceAnnualCents: 96000,
        currency: 'USD',
        maxStudentsPerClassroom: 150,
        maxActiveClassrooms: 50,
        maxSimultaneousSessions: 5,
        storageLimitMb: 20480,
        maxUploadSizeMb: 200,
        maxInstructors: 5,
        features: [
          'Configurable capacity (default 150 students)',
          'Multiple simultaneous live classrooms',
          'Advanced attendance & session history',
          'Isolated container code runner & snapshots',
          '20 GB classroom resource storage',
        ],
        isActive: true,
      },
      {
        slug: 'enterprise',
        name: 'Enterprise',
        tagline: 'For universities and engineering organizations',
        priceMonthlyCents: 25000,
        priceAnnualCents: 240000,
        currency: 'USD',
        maxStudentsPerClassroom: 500,
        maxActiveClassrooms: 250,
        maxSimultaneousSessions: 20,
        storageLimitMb: 102400,
        maxUploadSizeMb: 500,
        maxInstructors: 25,
        features: [
          'Configurable high capacity (default 500+)',
          'Multiple authorized instructor seats',
          'Organization analytics & audit trails',
          'Custom branding & priority processing',
          '100 GB classroom resource storage',
        ],
        isActive: true,
      },
    ])
    .onConflictDoNothing();
  })().catch((err) => {
    plansSeededPromise = null;
    throw err;
  });

  return plansSeededPromise;
}
