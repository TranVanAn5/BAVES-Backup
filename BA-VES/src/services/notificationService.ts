import { apiClient } from "./apiClient";

export type NotificationType =
  | "SubmissionReceived"
  | "ReviewRequestCreated"
  | "ReviewCompleted"
  | "BookingConfirmed"
  | "BookingCancelled"
  | "PaymentSucceeded"
  | "PaymentFailed"
  | "CohortJoinRequested"
  | "CohortJoinApproved"
  | "CohortJoinRejected"
  | string;

const TYPE_BY_ORDINAL: NotificationType[] = [
  "SubmissionReceived",
  "ReviewRequestCreated",
  "ReviewCompleted",
  "BookingConfirmed",
  "BookingCancelled",
  "PaymentSucceeded",
  "PaymentFailed",
  "CohortJoinRequested",
  "CohortJoinApproved",
  "CohortJoinRejected",
];

export function normalizeNotificationType(type: string | number | null | undefined): NotificationType {
  if (typeof type === "number") return TYPE_BY_ORDINAL[type] ?? String(type);
  if (typeof type === "string" && type.trim()) return type;
  return "SubmissionReceived";
}

export interface NotificationDto {
  id: number;
  type: NotificationType | number;
  title: string;
  body: string;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPageDto {
  items: NotificationDto[];
  page: number;
  pageSize: number;
  total: number;
  unreadCount: number;
}

export const notificationService = {
  async list(opts?: {
    unreadOnly?: boolean;
    page?: number;
    pageSize?: number;
  }): Promise<NotificationPageDto> {
    const params = new URLSearchParams();
    if (opts?.unreadOnly) params.set("unreadOnly", "true");
    params.set("page", String(opts?.page ?? 1));
    params.set("pageSize", String(opts?.pageSize ?? 20));
    const qs = params.toString();
    return apiClient.get<NotificationPageDto>(`/api/notifications?${qs}`);
  },

  async markRead(id: number): Promise<NotificationDto> {
    return apiClient.patch<NotificationDto>(`/api/notifications/${id}/read`);
  },

  async markAllRead(): Promise<{ markedCount: number }> {
    return apiClient.patch<{ markedCount: number }>("/api/notifications/read-all");
  },
};
