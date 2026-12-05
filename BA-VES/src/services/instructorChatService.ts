import { apiClient } from "./apiClient";

export interface InstructorChatMessageDto {
  id: number;
  conversationId: number;
  senderId: number;
  senderRole: "Learner" | "Instructor" | string;
  content: string;
  sentAt: string;
  isRead: boolean;
}

export interface InstructorConversationDto {
  id: number;
  instructorId: number;
  instructorName: string;
  instructorAvatarUrl?: string | null;
  learnerId: number;
  learnerName: string;
  learnerAvatarUrl?: string | null;
  cohortId: number | null;
  cohortCode: string | null;
  cohortName: string | null;
  createdAt: string;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
}

export interface InstructorConversationDetailDto {
  conversation: InstructorConversationDto;
  messages: InstructorChatMessageDto[];
}

export const instructorChatService = {
  listConversations(): Promise<InstructorConversationDto[]> {
    return apiClient.get<InstructorConversationDto[]>("/api/instructor-chat/conversations");
  },

  openConversation(payload: {
    cohortId: number;
    learnerId?: number;
  }): Promise<InstructorConversationDetailDto> {
    return apiClient.post<InstructorConversationDetailDto>(
      "/api/instructor-chat/conversations/open",
      payload
    );
  },

  getConversation(id: number): Promise<InstructorConversationDetailDto> {
    return apiClient.get<InstructorConversationDetailDto>(
      `/api/instructor-chat/conversations/${id}`
    );
  },

  sendMessage(id: number, content: string): Promise<InstructorChatMessageDto> {
    return apiClient.post<InstructorChatMessageDto>(
      `/api/instructor-chat/conversations/${id}/messages`,
      { content }
    );
  },
};
