import { apiClient } from "./apiClient";
import type { HumanReviewDto } from "./assessmentService";

export type BookingStatus = "Pending" | "Confirmed" | "InProgress" | "Completed" | "Cancelled";
export type AvailabilitySlotStatus = "Open" | "Booked" | "Cancelled";

const BOOKING_STATUS_BY_CODE: Record<number, BookingStatus> = {
  0: "Pending",
  1: "Confirmed",
  2: "InProgress",
  3: "Completed",
  4: "Cancelled",
};

/** Normalize API status that may arrive as string or numeric enum. */
export function normalizeBookingStatus(status: BookingStatus | number | string | null | undefined): BookingStatus {
  if (typeof status === "number") {
    return BOOKING_STATUS_BY_CODE[status] ?? "Pending";
  }
  const raw = String(status ?? "").trim();
  if (/^\d+$/.test(raw)) {
    return BOOKING_STATUS_BY_CODE[Number(raw)] ?? "Pending";
  }
  const named = (["Pending", "Confirmed", "InProgress", "Completed", "Cancelled"] as const).find(
    (x) => x.toLowerCase() === raw.toLowerCase()
  );
  return named ?? "Pending";
}

export function isCancelledBooking(status: BookingStatus | number | string | null | undefined): boolean {
  return normalizeBookingStatus(status) === "Cancelled";
}

export function isActiveBookingStatus(status: BookingStatus | number | string | null | undefined): boolean {
  const s = normalizeBookingStatus(status);
  return s === "Pending" || s === "Confirmed" || s === "InProgress";
}

export type SessionWindowState = {
  canOpen: boolean;
  canStart: boolean;
  reason: string | null;
  opensAt: Date | null;
  endsAt: Date | null;
};

/** Phòng chat chỉ mở/bắt đầu khi đã tới giờ bắt đầu lịch và chưa quá giờ kết thúc. */
export function getBookingSessionWindow(
  booking: Pick<ExpertBookingDto, "status" | "scheduledStartTime" | "scheduledEndTime" | "actualStartTime">,
  now: Date = new Date()
): SessionWindowState {
  const status = normalizeBookingStatus(booking.status);
  if (status === "Cancelled") {
    return { canOpen: false, canStart: false, reason: "Lịch hẹn đã hủy.", opensAt: null, endsAt: null };
  }
  if (status === "Completed") {
    return { canOpen: false, canStart: false, reason: "Buổi trao đổi đã kết thúc.", opensAt: null, endsAt: null };
  }

  const opensAt = booking.scheduledStartTime ? new Date(booking.scheduledStartTime) : null;
  const endsAt = booking.scheduledEndTime
    ? new Date(booking.scheduledEndTime)
    : opensAt
      ? new Date(opensAt.getTime() + 2 * 60 * 60 * 1000)
      : null;

  if (status === "InProgress") {
    return {
      canOpen: true,
      canStart: false,
      reason: null,
      opensAt,
      endsAt,
    };
  }

  if (opensAt && now.getTime() < opensAt.getTime()) {
    const label = opensAt.toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    return {
      canOpen: false,
      canStart: false,
      reason: `Chưa đến giờ hẹn. Mở phòng từ ${label}.`,
      opensAt,
      endsAt,
    };
  }

  if (endsAt && now.getTime() >= endsAt.getTime()) {
    const label = endsAt.toLocaleString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    return {
      canOpen: false,
      canStart: false,
      reason: `Đã quá khung giờ hẹn (kết thúc ${label}).`,
      opensAt,
      endsAt,
    };
  }

  return { canOpen: true, canStart: true, reason: null, opensAt, endsAt };
}

export interface CreateExpertBookingRequest {
  reviewRequestId: number;
  availabilitySlotId: number;
  learnerNote?: string;
}

export interface CreateAvailabilitySlotItem {
  startsAt: string;
  endsAt: string;
}

export interface CreateExpertAvailabilitySlotsRequest {
  slots: CreateAvailabilitySlotItem[];
}

export interface ExpertAvailabilitySlotDto {
  id: number;
  expertId: number;
  weekStartDate: string;
  startsAt: string;
  endsAt: string;
  status: AvailabilitySlotStatus;
  bookingId?: number | null;
  createdAt: string;
}

export interface NextWeekWindowDto {
  weekStartDate: string;
  weekEndDate: string;
  canPublishToday: boolean;
  timeZoneId: string;
  guidance: string;
  publishWindowOpensAt?: string | null;
  publishWindowClosesAt?: string | null;
}

export interface SendConsultationMessageRequest {
  content: string;
}

export interface UpdateBookingStatusRequest {
  status: BookingStatus;
  expertSummaryNote?: string;
}

export interface ConsultationMessageDto {
  id: number;
  bookingId: number;
  senderId: number;
  senderRole: string;
  content: string;
  sentAt: string;
  isRead: boolean;
}

export interface ExpertBookingDto {
  id: number;
  reviewRequestId: number;
  submissionId: number;
  learnerId: number;
  expertId: number;
  availabilitySlotId?: number | null;
  status: BookingStatus;
  scheduledStartTime?: string;
  scheduledEndTime?: string;
  actualStartTime?: string;
  actualEndTime?: string;
  learnerNote?: string;
  expertSummaryNote?: string;
  autoClosed?: boolean;
  createdAt: string;
  learnerCancelUsed?: boolean;
  expertRescheduleUsed?: boolean;
  canLearnerCancel?: boolean;
  canExpertReschedule?: boolean;
  learnerName?: string | null;
}

/** Đặt lịch (learner) phải trước giờ bắt đầu tối thiểu 4 giờ. */
export const MIN_BOOK_AHEAD_MS = 4 * 60 * 60 * 1000;
/** Hủy / đổi lịch đã đặt phải trước giờ bắt đầu tối thiểu 2 giờ. */
export const MIN_CANCEL_AHEAD_MS = 2 * 60 * 60 * 1000;
/** Expert tạo/bỏ slot trống phải trước giờ bắt đầu slot ≥ 6 giờ. */
export const MIN_AVAILABILITY_EDIT_AHEAD_MS = 6 * 60 * 60 * 1000;

export function isSlotBookableNow(startsAt: string | Date, now: Date = new Date()): boolean {
  const start = startsAt instanceof Date ? startsAt : new Date(startsAt);
  return start.getTime() - now.getTime() >= MIN_BOOK_AHEAD_MS;
}

/** Expert còn được chọn/bỏ slot trống này không (trước start ≥ 6 giờ). */
export function canEditOpenAvailabilitySlot(startsAt: string | Date, now: Date = new Date()): boolean {
  const start = startsAt instanceof Date ? startsAt : new Date(startsAt);
  return start.getTime() - now.getTime() >= MIN_AVAILABILITY_EDIT_AHEAD_MS;
}

export function availabilityEditDeadline(startsAt: string | Date): Date {
  const start = startsAt instanceof Date ? startsAt : new Date(startsAt);
  return new Date(start.getTime() - MIN_AVAILABILITY_EDIT_AHEAD_MS);
}

export interface BookingChatDossierDto {
  booking: ExpertBookingDto;
  reviewDossier?: HumanReviewDto;
  messages: ConsultationMessageDto[];
}

export const bookingService = {
  createBooking: async (request: CreateExpertBookingRequest): Promise<ExpertBookingDto> => {
    return apiClient.post<ExpertBookingDto>("/api/assessment/bookings", request);
  },

  getMyBookings: async (): Promise<ExpertBookingDto[]> => {
    return apiClient.get<ExpertBookingDto[]>("/api/assessment/bookings/me");
  },

  getExpertBookings: async (): Promise<ExpertBookingDto[]> => {
    return apiClient.get<ExpertBookingDto[]>("/api/assessment/bookings/expert");
  },

  getBookingChatDossier: async (id: number): Promise<BookingChatDossierDto> => {
    return apiClient.get<BookingChatDossierDto>(`/api/assessment/bookings/${id}/chat`);
  },

  sendMessage: async (id: number, content: string): Promise<ConsultationMessageDto> => {
    return apiClient.post<ConsultationMessageDto>(`/api/assessment/bookings/${id}/messages`, {
      content,
    });
  },

  updateBookingStatus: async (
    id: number,
    payload: UpdateBookingStatusRequest
  ): Promise<ExpertBookingDto> => {
    return apiClient.put<ExpertBookingDto>(`/api/assessment/bookings/${id}/status`, payload);
  },

  closeSession: async (id: number, expertSummaryNote?: string): Promise<ExpertBookingDto> => {
    return apiClient.post<ExpertBookingDto>(`/api/assessment/bookings/${id}/close`, {
      status: "Completed",
      expertSummaryNote,
    });
  },

  cancelBooking: async (id: number, reason?: string): Promise<ExpertBookingDto> => {
    const qs = reason ? `?reason=${encodeURIComponent(reason)}` : "";
    return apiClient.post<ExpertBookingDto>(`/api/assessment/bookings/${id}/cancel${qs}`, {});
  },

  rescheduleByExpert: async (id: number, reason?: string): Promise<ExpertBookingDto> => {
    return apiClient.post<ExpertBookingDto>(`/api/assessment/bookings/${id}/reschedule`, {
      reason: reason || undefined,
    });
  },

  getNextWeekWindow: async (): Promise<NextWeekWindowDto> => {
    return apiClient.get<NextWeekWindowDto>("/api/assessment/bookings/availability/next-week");
  },

  publishAvailability: async (
    slots: CreateAvailabilitySlotItem[],
    allowAnyDay = true
  ): Promise<ExpertAvailabilitySlotDto[]> => {
    const qs = allowAnyDay ? "?allowAnyDay=true" : "";
    return apiClient.post<ExpertAvailabilitySlotDto[]>(
      `/api/assessment/bookings/availability${qs}`,
      { slots }
    );
  },

  getMyAvailability: async (weekStart?: string): Promise<ExpertAvailabilitySlotDto[]> => {
    const qs = weekStart ? `?weekStart=${encodeURIComponent(weekStart)}` : "";
    return apiClient.get<ExpertAvailabilitySlotDto[]>(
      `/api/assessment/bookings/availability/me${qs}`
    );
  },

  cancelAvailabilitySlot: async (slotId: number): Promise<ExpertAvailabilitySlotDto> => {
    return apiClient.post<ExpertAvailabilitySlotDto>(
      `/api/assessment/bookings/availability/${slotId}/cancel`,
      {}
    );
  },

  getOpenSlotsForExpert: async (expertId: number): Promise<ExpertAvailabilitySlotDto[]> => {
    return apiClient.get<ExpertAvailabilitySlotDto[]>(
      `/api/assessment/bookings/availability/expert/${expertId}/open`
    );
  },
};
