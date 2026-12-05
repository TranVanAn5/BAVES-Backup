import * as signalR from "@microsoft/signalr";
import { API_BASE_URL, getStoredTokens } from "./apiClient";

export const RealtimeEvents = {
  NotificationCreated: "notificationCreated",
  BookingChatMessage: "bookingChatMessage",
  InstructorChatMessage: "instructorChatMessage",
  BookingUpdated: "bookingUpdated",
  AvailabilityUpdated: "availabilityUpdated",
  ReviewUpdated: "reviewUpdated",
} as const;

export type RealtimeEventName = (typeof RealtimeEvents)[keyof typeof RealtimeEvents];

type Handler = (payload: unknown) => void;

const listeners = new Map<string, Set<Handler>>();
let connection: signalR.HubConnection | null = null;
let startPromise: Promise<void> | null = null;

function emit(event: string, payload: unknown) {
  const set = listeners.get(event);
  if (!set) return;
  for (const handler of set) {
    try {
      handler(payload);
    } catch (err) {
      console.warn(`[realtime] handler error for ${event}`, err);
    }
  }
}

export function onRealtime(event: RealtimeEventName | string, handler: Handler): () => void {
  let set = listeners.get(event);
  if (!set) {
    set = new Set();
    listeners.set(event, set);
  }
  set.add(handler);
  return () => {
    set?.delete(handler);
  };
}

export async function startRealtime(): Promise<void> {
  const token = getStoredTokens().accessToken;
  if (!token) {
    await stopRealtime();
    return;
  }

  if (connection && connection.state !== signalR.HubConnectionState.Disconnected) {
    return startPromise ?? Promise.resolve();
  }

  connection = new signalR.HubConnectionBuilder()
    .withUrl(`${API_BASE_URL.replace(/\/$/, "")}/hubs/realtime`, {
      accessTokenFactory: () => getStoredTokens().accessToken || "",
    })
    .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
    .configureLogging(signalR.LogLevel.Warning)
    .build();

  for (const eventName of Object.values(RealtimeEvents)) {
    connection.on(eventName, (payload: unknown) => emit(eventName, payload));
  }

  connection.onreconnected(() => {
    emit("reconnected", null);
  });

  startPromise = connection
    .start()
    .then(() => {
      /* connected */
    })
    .catch((err) => {
      console.warn("[realtime] connect failed", err);
      connection = null;
      throw err;
    })
    .finally(() => {
      startPromise = null;
    });

  return startPromise;
}

export async function stopRealtime(): Promise<void> {
  const current = connection;
  connection = null;
  startPromise = null;
  if (!current) return;
  try {
    await current.stop();
  } catch {
    /* ignore */
  }
}

export function isRealtimeConnected(): boolean {
  return connection?.state === signalR.HubConnectionState.Connected;
}

export async function watchAvailability(expertId: number): Promise<void> {
  if (!expertId || !connection || connection.state !== signalR.HubConnectionState.Connected) return;
  try {
    await connection.invoke("WatchAvailability", expertId);
  } catch (err) {
    console.warn("[realtime] WatchAvailability failed", err);
  }
}

export async function unwatchAvailability(expertId: number): Promise<void> {
  if (!expertId || !connection || connection.state !== signalR.HubConnectionState.Connected) return;
  try {
    await connection.invoke("UnwatchAvailability", expertId);
  } catch {
    /* ignore */
  }
}
