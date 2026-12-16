// server.ts
import http from 'node:http';
import { parse } from 'node:url';
import next from 'next';
import { WebSocketServer, WebSocket } from 'ws';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  boardStates,
  chatMessages,
  chatReactions,
  classroomMembers,
  classrooms,
  projectFiles,
  projects,
  questionPermissions,
  reactions,
  users,
} from './src/db/schema.ts';
import { isAuthorizedAdmin, SESSION_COOKIE_NAME, verifyTokenString } from './src/lib/auth-server.ts';
import { getRealtimeHub } from './src/lib/realtime-hub.ts';

const ALLOWED_CHAT_EMOJIS = new Set(['👍', '❤️', '🔥', '🎉', '👏', '🤔', '✅', '😂']);

async function getAggregatedReactionsForMessage(chatMessageId: number) {
  const rows = await db
    .select({
      emoji: chatReactions.emoji,
      userId: chatReactions.userId,
      userName: users.name,
    })
    .from(chatReactions)
    .innerJoin(users, eq(chatReactions.userId, users.id))
    .where(eq(chatReactions.chatMessageId, chatMessageId));

  const grouped = new Map<
    string,
    { emoji: string; count: number; userIds: number[]; userNames: string[] }
  >();
  for (const r of rows) {
    const cur = grouped.get(r.emoji) || {
      emoji: r.emoji,
      count: 0,
      userIds: [],
      userNames: [],
    };
    cur.count += 1;
    cur.userIds.push(r.userId);
    cur.userNames.push(r.userName);
    grouped.set(r.emoji, cur);
  }
  return Array.from(grouped.values());
}

const dev = process.env.NODE_ENV !== 'production';
const hostname = '0.0.0.0';
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

app.prepare().then(() => {
  const server = http.createServer((req, res) => {
    const parsedUrl = parse(req.url || '/', true);
    const pathname = parsedUrl.pathname || '/';
    if (pathname.startsWith('/api/') || (dev && !pathname.startsWith('/_next/'))) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    }
    handle(req, res, parsedUrl);
  });

  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: {
      zlibDeflateOptions: { level: 3 },
      threshold: 1024,
    },
  });
  const hub = getRealtimeHub();

  // Keep-alive sweep with 2-miss tolerance so transient slow-network jitter never kills active sessions
  const wsSweep = setInterval(() => {
    wss.clients.forEach((client) => {
      const peer = hub.getPeer(client);
      if (peer) {
        if (peer.isAlive === false) {
          peer.missedPings = (peer.missedPings || 0) + 1;
          if (peer.missedPings >= 2) {
            client.terminate();
            return;
          }
        } else {
          peer.missedPings = 0;
        }
        peer.isAlive = false;
      }
      if (client.readyState === WebSocket.OPEN) {
        client.ping();
      }
    });
  }, 25000);
  server.on('close', () => clearInterval(wsSweep));

  server.on('upgrade', async (req, socket, head) => {
    const parsedUrl = parse(req.url || '/', true);
    if (parsedUrl.pathname !== '/ws') {
      // Allow Next.js internal upgrades if any
      return;
    }

    try {
      const cookies = parseCookies(req.headers.cookie);
      const token =
        (typeof parsedUrl.query.token === 'string' && parsedUrl.query.token) ||
        cookies[SESSION_COOKIE_NAME] ||
        '';

      const user = await verifyTokenString(token);
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const scopeParam = typeof parsedUrl.query.scope === 'string' ? parsedUrl.query.scope : '';
      if (scopeParam === 'admin' || scopeParam === 'student') {
        if (scopeParam === 'admin' && !isAuthorizedAdmin(user)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }

        wss.handleUpgrade(req, socket, head, (ws) => {
          const globalClient = {
            ws,
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
            userRole: user.role,
            scope: scopeParam,
            isAlive: true,
            missedPings: 0,
            connectedAt: Date.now(),
          } as const;

          const mutableClient = { ...globalClient };

          ws.on('pong', () => {
            mutableClient.isAlive = true;
            mutableClient.missedPings = 0;
          });

          hub.addGlobalClient(mutableClient);

          ws.on('message', (raw) => {
            mutableClient.isAlive = true;
            mutableClient.missedPings = 0;
            try {
              const parsedMsg = JSON.parse(raw.toString()) as { event?: string };
              if (parsedMsg.event === 'ping' && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ event: 'pong', ts: Date.now() }));
              }
            } catch {
              // Ignore malformed frames
            }
          });

          ws.on('close', () => {
            const removed = hub.removeGlobalClient(ws);
            if (removed && removed.scope === 'student' && removed.userRole === 'student') {
              hub.broadcastToAdmins('student:presence-updated', {
                action: 'offline',
                userId: removed.userId,
                userName: removed.userName,
                userEmail: removed.userEmail,
                onlineStudents: hub.getOnlineStudents(),
              });
            }
          });

          if (scopeParam === 'admin') {
            ws.send(
              JSON.stringify({
                event: 'admin:init',
                payload: {
                  onlineStudents: hub.getOnlineStudents(),
                },
                ts: Date.now(),
              })
            );
          } else {
            ws.send(
              JSON.stringify({
                event: 'student:init',
                payload: {
                  userId: user.id,
                  connectedAt: mutableClient.connectedAt,
                },
                ts: Date.now(),
              })
            );
            if (user.role === 'student') {
              hub.broadcastToAdmins('student:presence-updated', {
                action: 'online',
                userId: user.id,
                userName: user.name,
                userEmail: user.email,
                onlineStudents: hub.getOnlineStudents(),
              });
            }
          }
        });
        return;
      }

      const classroomId = Number(parsedUrl.query.classroomId);
      if (!Number.isInteger(classroomId) || classroomId <= 0) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const classroomRows = await db
        .select()
        .from(classrooms)
        .where(eq(classrooms.id, classroomId))
        .limit(1);

      if (classroomRows.length === 0) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const classroom = classroomRows[0];
      const isInstructor = classroom.instructorId === user.id || user.role === 'admin';

      let memberRecord: typeof classroomMembers.$inferSelect | null = null;
      if (!isInstructor) {
        const members = await db
          .select()
          .from(classroomMembers)
          .where(
            and(
              eq(classroomMembers.classroomId, classroomId),
              eq(classroomMembers.userId, user.id)
            )
          )
          .limit(1);

        if (members.length === 0 || members[0].membershipStatus !== 'approved') {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        memberRecord = members[0];
      }

      wss.handleUpgrade(req, socket, head, async (ws) => {
        const peer = {
          ws,
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          userRole: isInstructor ? 'instructor' : 'student',
          avatarUrl: user.avatarUrl,
          classroomId,
          isInstructor,
          canEditCode: isInstructor || Boolean(memberRecord?.canEditCode),
          micAllowed: isInstructor || Boolean(memberRecord?.micAllowed),
          micEnabled: false,
          cameraEnabled: false,
          isSpeaking: false,
          audioLevel: 0,
          isAlive: true,
          missedPings: 0,
          connectedAt: Date.now(),
        };

        ws.on('pong', () => {
          peer.isAlive = true;
          peer.missedPings = 0;
        });

        hub.addPeer(peer);

        const pendingFileWrites = new Map<string, ReturnType<typeof setTimeout>>();
        const earlyMessages: string[] = [];
        let syncInitialized = false;
        let socketClosed = false;

        const processMessage = async (rawStr: string) => {
          peer.isAlive = true;
          peer.missedPings = 0;
          let parsedMsg: { event: string; payload?: Record<string, unknown> };
          try {
            parsedMsg = JSON.parse(rawStr);
          } catch {
            return;
          }

          const { event, payload = {} } = parsedMsg;
          if (!event) return;

          if (event === 'ping') {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ event: 'pong', ts: Date.now() }));
            }
            return;
          }

          // Zero-DB-latency in-memory permission check (kept fresh by participants PATCH)
          const canEdit = peer.isInstructor || peer.canEditCode;

          switch (event) {
            case 'editor:document-updated': {
              if (!canEdit) return;
              const filePath = String(payload.filePath || '');
              const content = typeof payload.content === 'string' ? payload.content : '';
              const yjsUpdate = typeof payload.yjsUpdate === 'string' ? payload.yjsUpdate : undefined;
              const yjsStateBase64 =
                typeof payload.yjsStateBase64 === 'string' ? payload.yjsStateBase64 : undefined;

              // Broadcast immediately to connected peers first for sub-ms live code sync
              hub.broadcastToRoom(
                classroomId,
                'editor:document-updated',
                { filePath, content, yjsUpdate, authorId: peer.userId },
                ws
              );

              // Coalesce Postgres persistence so rapid typing never stalls WebSocket traffic
              if (filePath) {
                const prevTimer = pendingFileWrites.get(filePath);
                if (prevTimer) clearTimeout(prevTimer);
                pendingFileWrites.set(
                  filePath,
                  setTimeout(async () => {
                    pendingFileWrites.delete(filePath);
                    try {
                      const [p] = await db
                        .select({ id: projects.id })
                        .from(projects)
                        .where(eq(projects.classroomId, classroomId))
                        .limit(1);
                      if (!p) return;
                      await Promise.all([
                        db
                          .update(projectFiles)
                          .set({ content, updatedAt: new Date() })
                          .where(
                            and(eq(projectFiles.projectId, p.id), eq(projectFiles.path, filePath))
                          ),
                        yjsStateBase64 !== undefined
                          ? db
                              .update(projects)
                              .set({ yjsStateBase64, updatedAt: new Date() })
                              .where(eq(projects.id, p.id))
                          : Promise.resolve(),
                      ]);
                    } catch (err) {
                      console.error('Coalesced editor persist error:', err);
                    }
                  }, 250)
                );
              }
              break;
            }

            case 'editor:cursor-updated': {
              if (!canEdit) return;
              const rtState = hub.getRoomRuntime(classroomId);
              rtState.cursor = {
                filePath: String(payload.filePath || ''),
                lineNumber: Number(payload.lineNumber || 1),
                column: Number(payload.column || 1),
                selection: payload.selection as RoomCursorSelection | undefined,
              };
              hub.broadcastToRoom(
                classroomId,
                'editor:cursor-updated',
                { ...rtState.cursor, authorName: peer.userName },
                ws
              );
              break;
            }

            case 'editor:scroll-updated': {
              if (!canEdit) return;
              const rtState = hub.getRoomRuntime(classroomId);
              rtState.scrollTop = Number(payload.scrollTop || 0);
              hub.broadcastToRoom(
                classroomId,
                'editor:scroll-updated',
                { scrollTop: rtState.scrollTop, filePath: payload.filePath },
                ws
              );
              break;
            }

            case 'editor:active-file-changed': {
              if (!canEdit) return;
              const filePath = String(payload.filePath || '');
              if (filePath) {
                hub.broadcastToRoom(
                  classroomId,
                  'editor:active-file-changed',
                  { filePath },
                  ws
                );
                db.update(projects)
                  .set({ activeFilePath: filePath, updatedAt: new Date() })
                  .where(eq(projects.classroomId, classroomId))
                  .catch((err) => console.error('Active file persist error:', err));
              }
              break;
            }

            case 'preview:updated': {
              if (!peer.isInstructor) return;
              const rtState = hub.getRoomRuntime(classroomId);
              rtState.previewRevision += 1;
              hub.broadcastToRoom(
                classroomId,
                'preview:updated',
                { revision: rtState.previewRevision },
                ws
              );
              break;
            }

            case 'board:state-updated': {
              if (!peer.isInstructor) return;
              const updateData: Partial<typeof boardStates.$inferInsert> = {
                updatedAt: new Date(),
              };
              if (payload.activeResourceId !== undefined) {
                updateData.activeResourceId = payload.activeResourceId
                  ? Number(payload.activeResourceId)
                  : null;
              }
              if (typeof payload.currentPage === 'number') {
                updateData.currentPage = Math.max(1, Math.floor(payload.currentPage));
              }
              if (typeof payload.totalPages === 'number') {
                updateData.totalPages = Math.max(1, Math.floor(payload.totalPages));
              }
              if (typeof payload.zoomLevel === 'number') {
                updateData.zoomLevel = Math.min(300, Math.max(25, Math.floor(payload.zoomLevel)));
              }
              if (typeof payload.fitMode === 'string') {
                updateData.fitMode = payload.fitMode;
              }
              if (typeof payload.videoTimeSeconds === 'number') {
                updateData.videoTimeSeconds = Math.max(0, Math.floor(payload.videoTimeSeconds));
              }
              if (typeof payload.videoPlaying === 'boolean') {
                updateData.videoPlaying = payload.videoPlaying;
              }

              // Broadcast immediately so PDF page flips & video controls stay zero-lag even on slow DB
              hub.broadcastToRoom(
                classroomId,
                'board:state-updated',
                { classroomId, ...updateData },
                ws
              );
              db.update(boardStates)
                .set(updateData)
                .where(eq(boardStates.classroomId, classroomId))
                .catch((err) => console.error('Board state persist error:', err));
              break;
            }

            case 'chat:send': {
              const text = String(payload.message || '').trim().slice(0, 1200);
              if (!text) return;
              const isAnnouncement = Boolean(payload.isAnnouncement && peer.isInstructor);
              const rawReplyId = Number(payload.replyToId);
              const replyToId =
                Number.isInteger(rawReplyId) && rawReplyId > 0 ? rawReplyId : null;

              let replyTo: {
                id: number;
                userId: number;
                userName: string;
                userRole: string;
                message: string;
                messageType: string;
              } | null = null;

              if (replyToId) {
                const [parentRow] = await db
                  .select({
                    id: chatMessages.id,
                    userId: users.id,
                    userName: users.name,
                    userRole: users.role,
                    message: chatMessages.message,
                    messageType: chatMessages.messageType,
                  })
                  .from(chatMessages)
                  .innerJoin(users, eq(chatMessages.userId, users.id))
                  .where(
                    and(
                      eq(chatMessages.id, replyToId),
                      eq(chatMessages.classroomId, classroomId)
                    )
                  )
                  .limit(1);
                const parentVisible =
                  parentRow &&
                  (peer.isInstructor ||
                    parentRow.userId === peer.userId ||
                    parentRow.userId === classroom.instructorId ||
                    parentRow.userRole === 'admin');
                if (parentRow && parentVisible) {
                  replyTo = {
                    ...parentRow,
                    userRole:
                      parentRow.userId === classroom.instructorId || parentRow.userRole === 'admin'
                        ? 'instructor'
                        : 'student',
                  };
                }
              }

              const requestedType =
                payload.messageType === 'question'
                  ? 'question'
                  : isAnnouncement
                  ? 'announcement'
                  : !peer.isInstructor && !replyTo && text.endsWith('?')
                  ? 'question'
                  : 'message';

              const [inserted] = await db
                .insert(chatMessages)
                .values({
                  classroomId,
                  userId: peer.userId,
                  message: text,
                  messageType: requestedType,
                  replyToId: replyTo ? replyTo.id : null,
                  isAnnouncement,
                })
                .returning();

              const outboundMsg = {
                id: inserted.id,
                message: inserted.message,
                messageType: inserted.messageType,
                replyToId: inserted.replyToId,
                replyTo,
                reactions: [],
                isAnnouncement: inserted.isAnnouncement,
                createdAt: inserted.createdAt,
                userId: peer.userId,
                userName: peer.userName,
                userRole: peer.userRole,
              };

              if (peer.isInstructor) {
                if (replyTo && replyTo.userId !== peer.userId && !isAnnouncement) {
                  // Instructor direct reply to a student stays private to instructor + that student
                  hub.sendToClassroomInstructors(classroomId, 'chat:message', outboundMsg);
                  hub.sendToUser(replyTo.userId, 'chat:message', outboundMsg);
                } else {
                  hub.broadcastToRoom(classroomId, 'chat:message', outboundMsg);
                }
              } else {
                // Student messages only go to classroom instructors + sender's own sessions
                hub.sendToClassroomInstructors(classroomId, 'chat:message', outboundMsg);
                hub.sendToUser(peer.userId, 'chat:message', outboundMsg);
              }
              break;
            }

            case 'chat:react': {
              const chatMessageId = Number(payload.chatMessageId);
              const emoji = String(payload.emoji || '').trim();
              if (!Number.isInteger(chatMessageId) || chatMessageId <= 0) return;
              if (!ALLOWED_CHAT_EMOJIS.has(emoji)) return;

              const [targetMsg] = await db
                .select({ id: chatMessages.id, userId: chatMessages.userId })
                .from(chatMessages)
                .where(
                  and(
                    eq(chatMessages.id, chatMessageId),
                    eq(chatMessages.classroomId, classroomId)
                  )
                )
                .limit(1);
              if (!targetMsg) return;

              const [existingReact] = await db
                .select({ id: chatReactions.id })
                .from(chatReactions)
                .where(
                  and(
                    eq(chatReactions.chatMessageId, chatMessageId),
                    eq(chatReactions.userId, peer.userId),
                    eq(chatReactions.emoji, emoji)
                  )
                )
                .limit(1);

              if (existingReact) {
                await db.delete(chatReactions).where(eq(chatReactions.id, existingReact.id));
              } else {
                await db.insert(chatReactions).values({
                  classroomId,
                  chatMessageId,
                  userId: peer.userId,
                  emoji,
                });
              }

              const aggregated = await getAggregatedReactionsForMessage(chatMessageId);
              hub.sendToClassroomInstructors(classroomId, 'chat:reaction-updated', {
                chatMessageId,
                reactions: aggregated,
              });
              const studentAggregated = aggregated
                .filter((r) => r.userIds.includes(peer.userId))
                .map((r) => ({
                  emoji: r.emoji,
                  count: 1,
                  userIds: [peer.userId],
                  userNames: [peer.userName],
                }));
              hub.sendToUser(peer.userId, 'chat:reaction-updated', {
                chatMessageId,
                reactions: peer.isInstructor ? aggregated : studentAggregated,
              });
              break;
            }

            case 'reaction:toggled': {
              const type = String(payload.type || '');
              const allowed = ['like', 'applause', 'understanding', 'clarification', 'raise_hand'];
              if (!allowed.includes(type)) return;

              let toggledActive = true;
              let latestId: number | undefined;
              if (type === 'raise_hand') {
                const existing = await db
                  .select()
                  .from(reactions)
                  .where(
                    and(
                      eq(reactions.classroomId, classroomId),
                      eq(reactions.userId, peer.userId),
                      eq(reactions.type, 'raise_hand'),
                      eq(reactions.isActive, true)
                    )
                  )
                  .limit(1);

                if (existing.length > 0) {
                  await db
                    .update(reactions)
                    .set({ isActive: false })
                    .where(eq(reactions.id, existing[0].id));
                  toggledActive = false;
                  latestId = existing[0].id;
                } else {
                  const [ins] = await db
                    .insert(reactions)
                    .values({
                      classroomId,
                      userId: peer.userId,
                      type: 'raise_hand',
                      isActive: true,
                    })
                    .returning();
                  latestId = ins?.id;
                }
              } else {
                const [ins] = await db
                  .insert(reactions)
                  .values({
                    classroomId,
                    userId: peer.userId,
                    type,
                    isActive: true,
                  })
                  .returning();
                latestId = ins?.id;
              }

              const active = await db
                .select({
                  id: reactions.id,
                  type: reactions.type,
                  userId: reactions.userId,
                  userName: users.name,
                  isActive: reactions.isActive,
                })
                .from(reactions)
                .innerJoin(users, eq(reactions.userId, users.id))
                .where(and(eq(reactions.classroomId, classroomId), eq(reactions.isActive, true)));

              hub.sendToClassroomInstructors(classroomId, 'reaction:updated', {
                reactions: active,
                latest: { type, userId: peer.userId, userName: peer.userName },
              });
              hub.sendToUser(peer.userId, 'reaction:updated', {
                reactions: active.filter((r) => r.userId === peer.userId),
                latest: { type, userId: peer.userId, userName: peer.userName },
              });

              if (!peer.isInstructor) {
                hub.broadcastToAdmins('student:reaction', {
                  id: latestId || Date.now(),
                  type,
                  isActive: toggledActive,
                  userId: peer.userId,
                  userName: peer.userName,
                  userEmail: peer.userEmail || '',
                  classroomId,
                  classroomTitle: classroom.title,
                  createdAt: new Date().toISOString(),
                });
              }
              break;
            }

            case 'media:state': {
              const canMic = peer.isInstructor || peer.micAllowed;
              peer.micEnabled = canMic ? Boolean(payload.micEnabled) : false;
              peer.cameraEnabled = peer.isInstructor ? Boolean(payload.cameraEnabled) : false;
              if (!peer.micEnabled) {
                peer.isSpeaking = false;
                peer.audioLevel = 0;
              }
              const mediaPayload = {
                userId: peer.userId,
                micEnabled: peer.micEnabled,
                cameraEnabled: peer.cameraEnabled,
                isSpeaking: peer.isSpeaking,
                audioLevel: peer.audioLevel,
              };
              if (peer.isInstructor) {
                hub.broadcastToRoom(classroomId, 'media:state', mediaPayload);
              } else {
                hub.sendToClassroomInstructors(classroomId, 'media:state', mediaPayload);
                hub.sendToUser(peer.userId, 'media:state', mediaPayload);
              }
              break;
            }

            case 'media:speaking': {
              const isSpeaking = Boolean(payload.isSpeaking) && peer.micEnabled;
              const level = isSpeaking
                ? Math.min(1, Math.max(0, Number(payload.level) || 0))
                : 0;
              peer.isSpeaking = isSpeaking;
              peer.audioLevel = level;
              const speakPayload = {
                userId: peer.userId,
                isSpeaking: peer.isSpeaking,
                audioLevel: peer.audioLevel,
              };
              if (peer.isInstructor) {
                hub.broadcastToRoom(classroomId, 'media:speaking', speakPayload, ws);
              } else {
                hub.sendToClassroomInstructors(classroomId, 'media:speaking', speakPayload, ws);
              }
              break;
            }

            case 'webrtc:signal': {
              const targetUserId = Number(payload.targetUserId);
              if (!Number.isInteger(targetUserId)) return;
              if (!peer.isInstructor) {
                const targetIsInstructor = hub
                  .getRoomPeers(classroomId)
                  .some((p) => p.userId === targetUserId && p.isInstructor);
                if (!targetIsInstructor) return;
              }
              hub.sendToUser(targetUserId, 'webrtc:signal', {
                fromUserId: peer.userId,
                fromUserName: peer.userName,
                fromRole: peer.userRole,
                signal: payload.signal,
              });
              break;
            }
          }
        };

        // Attach message & close handlers synchronously before async DB sync:init so early frames never drop
        ws.on('message', (raw) => {
          const str = raw.toString();
          if (!syncInitialized) {
            earlyMessages.push(str);
            return;
          }
          void processMessage(str);
        });

        ws.on('close', async () => {
          socketClosed = true;
          for (const t of pendingFileWrites.values()) clearTimeout(t);
          pendingFileWrites.clear();
          const removed = hub.removePeer(ws);
          if (!removed) return;
          const stillConnected = hub
            .getRoomPeers(classroomId)
            .some((p) => p.userId === removed.userId);
          if (!stillConnected) {
            if (!removed.isInstructor) {
              await db
                .update(classroomMembers)
                .set({ isOnline: false, lastSeenAt: new Date() })
                .where(
                  and(
                    eq(classroomMembers.classroomId, classroomId),
                    eq(classroomMembers.userId, removed.userId)
                  )
                )
                .catch(() => {});
            }
            if (removed.isInstructor) {
              hub.broadcastToRoom(classroomId, 'classroom:left', {
                userId: removed.userId,
                userName: removed.userName,
              });
            } else {
              hub.sendToClassroomInstructors(classroomId, 'classroom:left', {
                userId: removed.userId,
                userName: removed.userName,
              });
              hub.broadcastToAdmins('student:presence-updated', {
                action: 'studio_offline',
                classroomId,
                userId: removed.userId,
                userName: removed.userName,
                onlineStudents: hub.getOnlineStudents(),
              });
            }
          }
        });

        // Run presence update + primary room snapshots in parallel
        const [, projRows, boardRows, qPermRows, recentChatRows, activeReactions] =
          await Promise.all([
            memberRecord
              ? db
                  .update(classroomMembers)
                  .set({
                    isOnline: true,
                    attendanceStatus: 'present',
                    lastSeenAt: new Date(),
                  })
                  .where(eq(classroomMembers.id, memberRecord.id))
              : Promise.resolve(),
            db
              .select()
              .from(projects)
              .where(eq(projects.classroomId, classroomId))
              .limit(1),
            db
              .select()
              .from(boardStates)
              .where(eq(boardStates.classroomId, classroomId))
              .limit(1),
            db
              .select()
              .from(questionPermissions)
              .where(eq(questionPermissions.classroomId, classroomId))
              .limit(1),
            db
              .select({
                id: chatMessages.id,
                message: chatMessages.message,
                messageType: chatMessages.messageType,
                replyToId: chatMessages.replyToId,
                isAnnouncement: chatMessages.isAnnouncement,
                createdAt: chatMessages.createdAt,
                userId: users.id,
                userName: users.name,
                userRole: users.role,
              })
              .from(chatMessages)
              .innerJoin(users, eq(chatMessages.userId, users.id))
              .where(
                peer.isInstructor
                  ? eq(chatMessages.classroomId, classroomId)
                  : and(
                      eq(chatMessages.classroomId, classroomId),
                      or(
                        eq(chatMessages.userId, peer.userId),
                        eq(chatMessages.userId, classroom.instructorId),
                        eq(chatMessages.isAnnouncement, true)
                      )
                    )
              )
              .orderBy(desc(chatMessages.createdAt))
              .limit(60),
            db
              .select({
                id: reactions.id,
                type: reactions.type,
                userId: reactions.userId,
                userName: users.name,
                isActive: reactions.isActive,
              })
              .from(reactions)
              .innerJoin(users, eq(reactions.userId, users.id))
              .where(
                peer.isInstructor
                  ? and(eq(reactions.classroomId, classroomId), eq(reactions.isActive, true))
                  : and(
                      eq(reactions.classroomId, classroomId),
                      eq(reactions.userId, peer.userId),
                      eq(reactions.isActive, true)
                    )
              ),
          ]);

        const proj = projRows[0];
        const board = boardRows[0];
        const qPerm = qPermRows[0];

        const chatIds = recentChatRows.map((c) => c.id);
        const replyParentIds = Array.from(
          new Set(
            recentChatRows
              .map((c) => c.replyToId)
              .filter((rid): rid is number => typeof rid === 'number' && rid > 0)
          )
        );

        const [files, parentRows, reactionRows] = await Promise.all([
          proj
            ? db.select().from(projectFiles).where(eq(projectFiles.projectId, proj.id))
            : Promise.resolve([]),
          replyParentIds.length > 0
            ? db
                .select({
                  id: chatMessages.id,
                  userId: users.id,
                  userName: users.name,
                  userRole: users.role,
                  message: chatMessages.message,
                  messageType: chatMessages.messageType,
                })
                .from(chatMessages)
                .innerJoin(users, eq(chatMessages.userId, users.id))
                .where(
                  and(
                    eq(chatMessages.classroomId, classroomId),
                    inArray(chatMessages.id, replyParentIds)
                  )
                )
            : Promise.resolve([]),
          chatIds.length > 0
            ? db
                .select({
                  chatMessageId: chatReactions.chatMessageId,
                  emoji: chatReactions.emoji,
                  userId: chatReactions.userId,
                  userName: users.name,
                })
                .from(chatReactions)
                .innerJoin(users, eq(chatReactions.userId, users.id))
                .where(
                  peer.isInstructor
                    ? inArray(chatReactions.chatMessageId, chatIds)
                    : and(
                        inArray(chatReactions.chatMessageId, chatIds),
                        eq(chatReactions.userId, peer.userId)
                      )
                )
            : Promise.resolve([]),
        ]);

        const parentById = new Map<
          number,
          { id: number; userId: number; userName: string; userRole: string; message: string; messageType: string }
        >();
        for (const pr of parentRows) {
          if (
            !peer.isInstructor &&
            pr.userId !== peer.userId &&
            pr.userId !== classroom.instructorId &&
            pr.userRole !== 'admin'
          ) {
            continue;
          }
          parentById.set(pr.id, {
            ...pr,
            userRole:
              pr.userId === classroom.instructorId || pr.userRole === 'admin'
                ? 'instructor'
                : 'student',
          });
        }

        const reactionsByMsgId = new Map<
          number,
          Array<{ emoji: string; count: number; userIds: number[]; userNames: string[] }>
        >();
        for (const r of reactionRows) {
          const list = reactionsByMsgId.get(r.chatMessageId) || [];
          let bucket = list.find((b) => b.emoji === r.emoji);
          if (!bucket) {
            bucket = { emoji: r.emoji, count: 0, userIds: [], userNames: [] };
            list.push(bucket);
          }
          bucket.count += 1;
          bucket.userIds.push(r.userId);
          bucket.userNames.push(r.userName);
          reactionsByMsgId.set(r.chatMessageId, list);
        }

        const enrichedChat = recentChatRows.map((c) => ({
          id: c.id,
          userId: c.userId,
          userName: c.userName,
          userRole:
            c.userId === classroom.instructorId || c.userRole === 'admin'
              ? 'instructor'
              : 'student',
          message: c.message,
          messageType: c.messageType,
          replyToId: c.replyToId,
          replyTo: c.replyToId ? parentById.get(c.replyToId) || null : null,
          reactions: reactionsByMsgId.get(c.id) || [],
          isAnnouncement: c.isAnnouncement,
          createdAt: c.createdAt,
        }));

        const rt = hub.getRoomRuntime(classroomId);
        const peers = hub
          .getRoomPeers(classroomId)
          .filter((p) => peer.isInstructor || p.isInstructor || p.userId === peer.userId)
          .map((p) => ({
            userId: p.userId,
            userName: p.userName,
            userRole: p.userRole,
            avatarUrl: p.avatarUrl,
            isInstructor: p.isInstructor,
            micEnabled: p.micEnabled,
            cameraEnabled: p.cameraEnabled,
            isSpeaking: p.isSpeaking,
            audioLevel: p.audioLevel,
          }));

        if (socketClosed || ws.readyState !== WebSocket.OPEN) {
          return;
        }

        ws.send(
          JSON.stringify({
            event: 'sync:init',
            payload: {
              classroomStatus: classroom.status,
              peers,
              project: proj || null,
              files,
              cursor: rt.cursor,
              scrollTop: rt.scrollTop,
              terminalCwd: rt.terminalCwd,
              terminalLogs: rt.terminalLogs,
              previewRevision: rt.previewRevision,
              boardState: board || null,
              questionPermission: qPerm || null,
              chat: enrichedChat.reverse(),
              reactions: activeReactions,
            },
            ts: Date.now(),
          })
        );

        const joinedPayload = {
          userId: peer.userId,
          userName: peer.userName,
          userRole: peer.userRole,
          avatarUrl: peer.avatarUrl,
          isInstructor: peer.isInstructor,
        };
        if (peer.isInstructor) {
          hub.broadcastToRoom(classroomId, 'classroom:joined', joinedPayload, ws);
        } else {
          hub.sendToClassroomInstructors(classroomId, 'classroom:joined', joinedPayload, ws);
        }

        if (!peer.isInstructor) {
          hub.broadcastToAdmins('student:presence-updated', {
            action: 'studio_online',
            classroomId,
            classroomTitle: classroom.title,
            userId: peer.userId,
            userName: peer.userName,
            userEmail: peer.userEmail || '',
            onlineStudents: hub.getOnlineStudents(),
          });
        }

        syncInitialized = true;
        if (earlyMessages.length > 0) {
          const queued = earlyMessages.splice(0);
          for (const str of queued) {
            await processMessage(str);
          }
        }
      });
    } catch (err) {
      console.error('WebSocket upgrade error:', err);
      socket.destroy();
    }
  });

  server.on('error', (err) => {
    console.error('Virtual Class Studio HTTP server error:', err);
    process.exit(1);
  });

  server.listen(port, hostname, () => {
    console.log(`> Virtual Class Studio server listening on http://${hostname}:${port}`);
  });
}).catch((err) => {
  console.error('Failed to initialize Next.js server:', err);
  process.exit(1);
});

interface RoomCursorSelection {
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}
