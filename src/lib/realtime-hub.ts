// src/lib/realtime-hub.ts
import type { WebSocket } from 'ws';

export interface ConnectedPeer {
  ws: WebSocket;
  userId: number;
  userName: string;
  userEmail?: string;
  userRole: string;
  avatarUrl: string | null;
  classroomId: number;
  isInstructor: boolean;
  canEditCode: boolean;
  micAllowed: boolean;
  micEnabled: boolean;
  cameraEnabled: boolean;
  isSpeaking: boolean;
  audioLevel: number;
  isAlive?: boolean;
  missedPings?: number;
  connectedAt: number;
}

export interface GlobalDashboardClient {
  ws: WebSocket;
  userId: number;
  userName: string;
  userEmail: string;
  userRole: string;
  scope: 'admin' | 'student';
  isAlive?: boolean;
  missedPings?: number;
  connectedAt: number;
}

export interface OnlineStudentSummary {
  userId: number;
  name: string;
  email: string;
  source: 'dashboard' | 'classroom';
  classroomId?: number;
  connectedAt: number;
}

export interface RoomRuntimeState {
  cursor: {
    filePath: string;
    lineNumber: number;
    column: number;
    selection?: {
      startLineNumber: number;
      startColumn: number;
      endLineNumber: number;
      endColumn: number;
    };
  } | null;
  scrollTop: number;
  terminalCwd: string;
  terminalLogs: Array<{
    id: string;
    level: 'info' | 'warn' | 'error' | 'stdout' | 'cmd';
    text: string;
    timestamp: string;
  }>;
  previewRevision: number;
  lastPreviewError: string | null;
}

class RealtimeHub {
  private rooms = new Map<number, Map<WebSocket, ConnectedPeer>>();
  private userSockets = new Map<number, Set<WebSocket>>();
  private roomRuntime = new Map<number, RoomRuntimeState>();
  private adminClients = new Map<WebSocket, GlobalDashboardClient>();
  private studentClients = new Map<WebSocket, GlobalDashboardClient>();

  getRoomRuntime(classroomId: number): RoomRuntimeState {
    let state = this.roomRuntime.get(classroomId);
    if (!state) {
      state = {
        cursor: null,
        scrollTop: 0,
        terminalCwd: '',
        terminalLogs: [],
        previewRevision: 1,
        lastPreviewError: null,
      };
      this.roomRuntime.set(classroomId, state);
    }
    return state;
  }

  private registerUserSocket(userId: number, ws: WebSocket) {
    let uSet = this.userSockets.get(userId);
    if (!uSet) {
      uSet = new Set();
      this.userSockets.set(userId, uSet);
    }
    uSet.add(ws);
  }

  private unregisterUserSocket(userId: number, ws: WebSocket) {
    const uSet = this.userSockets.get(userId);
    if (uSet) {
      uSet.delete(ws);
      if (uSet.size === 0) {
        this.userSockets.delete(userId);
      }
    }
  }

  addPeer(peer: ConnectedPeer) {
    let room = this.rooms.get(peer.classroomId);
    if (!room) {
      room = new Map();
      this.rooms.set(peer.classroomId, room);
    }
    room.set(peer.ws, peer);
    this.registerUserSocket(peer.userId, peer.ws);
  }

  removePeer(ws: WebSocket): ConnectedPeer | null {
    for (const [classroomId, room] of this.rooms.entries()) {
      const peer = room.get(ws);
      if (peer) {
        room.delete(ws);
        if (room.size === 0) {
          this.rooms.delete(classroomId);
        }
        this.unregisterUserSocket(peer.userId, ws);
        return peer;
      }
    }
    return null;
  }

  addGlobalClient(client: GlobalDashboardClient) {
    if (client.scope === 'admin') {
      this.adminClients.set(client.ws, client);
    } else {
      this.studentClients.set(client.ws, client);
    }
    this.registerUserSocket(client.userId, client.ws);
  }

  removeGlobalClient(ws: WebSocket): GlobalDashboardClient | null {
    const admin = this.adminClients.get(ws);
    if (admin) {
      this.adminClients.delete(ws);
      this.unregisterUserSocket(admin.userId, ws);
      return admin;
    }
    const student = this.studentClients.get(ws);
    if (student) {
      this.studentClients.delete(ws);
      this.unregisterUserSocket(student.userId, ws);
      return student;
    }
    return null;
  }

  getPeer(ws: WebSocket): ConnectedPeer | GlobalDashboardClient | null {
    for (const room of this.rooms.values()) {
      const peer = room.get(ws);
      if (peer) return peer;
    }
    return this.adminClients.get(ws) || this.studentClients.get(ws) || null;
  }

  updatePeerPermissions(
    classroomId: number,
    userId: number,
    patch: { canEditCode?: boolean; micAllowed?: boolean }
  ) {
    const room = this.rooms.get(classroomId);
    if (!room) return;
    for (const peer of room.values()) {
      if (peer.userId === userId) {
        if (typeof patch.canEditCode === 'boolean') {
          peer.canEditCode = peer.isInstructor || patch.canEditCode;
        }
        if (typeof patch.micAllowed === 'boolean') {
          peer.micAllowed = peer.isInstructor || patch.micAllowed;
          if (!peer.micAllowed) {
            peer.micEnabled = false;
            peer.isSpeaking = false;
            peer.audioLevel = 0;
          }
        }
      }
    }
  }

  getRoomPeers(classroomId: number): ConnectedPeer[] {
    const room = this.rooms.get(classroomId);
    if (!room) return [];
    const byUser = new Map<number, ConnectedPeer>();
    for (const peer of room.values()) {
      byUser.set(peer.userId, peer);
    }
    return Array.from(byUser.values());
  }

  getOnlineStudents(): OnlineStudentSummary[] {
    const byUser = new Map<number, OnlineStudentSummary>();

    for (const client of this.studentClients.values()) {
      if (client.userRole === 'student') {
        byUser.set(client.userId, {
          userId: client.userId,
          name: client.userName,
          email: client.userEmail,
          source: 'dashboard',
          connectedAt: client.connectedAt,
        });
      }
    }

    for (const room of this.rooms.values()) {
      for (const peer of room.values()) {
        if (!peer.isInstructor && peer.userRole === 'student') {
          byUser.set(peer.userId, {
            userId: peer.userId,
            name: peer.userName,
            email: peer.userEmail || '',
            source: 'classroom',
            classroomId: peer.classroomId,
            connectedAt: peer.connectedAt,
          });
        }
      }
    }

    return Array.from(byUser.values());
  }

  broadcastToRoom(classroomId: number, event: string, payload: unknown, excludeWs?: WebSocket) {
    const room = this.rooms.get(classroomId);
    if (!room) return;
    const message = JSON.stringify({ event, payload, ts: Date.now() });
    for (const [client] of room.entries()) {
      if (excludeWs && client === excludeWs) continue;
      if (client.readyState === 1) {
        client.send(message);
      }
    }
  }

  sendToClassroomInstructors(
    classroomId: number,
    event: string,
    payload: unknown,
    excludeWs?: WebSocket
  ) {
    const room = this.rooms.get(classroomId);
    if (!room) return;
    const message = JSON.stringify({ event, payload, ts: Date.now() });
    for (const [client, peer] of room.entries()) {
      if (!peer.isInstructor) continue;
      if (excludeWs && client === excludeWs) continue;
      if (client.readyState === 1) {
        client.send(message);
      }
    }
  }

  broadcastToAdmins(event: string, payload: unknown, excludeWs?: WebSocket) {
    if (this.adminClients.size === 0) return;
    const message = JSON.stringify({ event, payload, ts: Date.now() });
    for (const [ws] of this.adminClients.entries()) {
      if (excludeWs && ws === excludeWs) continue;
      if (ws.readyState === 1) {
        ws.send(message);
      }
    }
  }

  broadcastToAllStudents(event: string, payload: unknown, excludeWs?: WebSocket) {
    const message = JSON.stringify({ event, payload, ts: Date.now() });
    const sentSockets = new Set<WebSocket>();
    for (const [ws] of this.studentClients.entries()) {
      if (excludeWs && ws === excludeWs) continue;
      if (ws.readyState === 1) {
        ws.send(message);
        sentSockets.add(ws);
      }
    }
    for (const room of this.rooms.values()) {
      for (const [ws, peer] of room.entries()) {
        if (peer.isInstructor || (excludeWs && ws === excludeWs) || sentSockets.has(ws)) continue;
        if (ws.readyState === 1) {
          ws.send(message);
          sentSockets.add(ws);
        }
      }
    }
  }

  sendToUser(userId: number, event: string, payload: unknown) {
    const uSet = this.userSockets.get(userId);
    if (!uSet) return;
    const message = JSON.stringify({ event, payload, ts: Date.now() });
    for (const client of uSet) {
      if (client.readyState === 1) {
        client.send(message);
      }
    }
  }

  appendTerminalLog(
    classroomId: number,
    level: 'info' | 'warn' | 'error' | 'stdout' | 'cmd',
    text: string
  ) {
    const rt = this.getRoomRuntime(classroomId);
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      level,
      text,
      timestamp: new Date().toISOString(),
    };
    rt.terminalLogs = [...rt.terminalLogs.slice(-200), entry];
    this.broadcastToRoom(classroomId, 'terminal:output', entry);
    return entry;
  }
}

declare global {
  var _vcsRealtimeHub: RealtimeHub | undefined;
}

export function getRealtimeHub(): RealtimeHub {
  if (!global._vcsRealtimeHub) {
    global._vcsRealtimeHub = new RealtimeHub();
  }
  return global._vcsRealtimeHub;
}
