import axios from 'axios';
import { authService } from './auth.service';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const getAuthToken = async () => {
  return await authService.getIdToken();
};

export const downloadBookingTickets = async (bookingId: string) => {
  const token = await getAuthToken();

  const response = await axios.get(`${API_URL}/tickets/${bookingId}/download`, {
    responseType: 'blob',
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  });

  const contentDisposition = response.headers['content-disposition'] as string | undefined;
  const fileNameMatch = contentDisposition?.match(/filename="?([^";]+)"?/i);
  const fileName = fileNameMatch?.[1] || `quickseat-ticket-${bookingId}.pdf`;
  const blobUrl = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(blobUrl);
};

export interface TicketValidationData {
  ticketId: string;
  bookingId: string;
  seatNumber: string;
  status: 'ACTIVE' | 'USED' | 'CANCELLED';
}

export interface TicketValidationResult {
  success: boolean;
  message: string;
  data?: TicketValidationData;
  /** true only when this scan is the one that flipped ACTIVE -> USED */
  isNewlyValidated: boolean;
}

/**
 * Sends the raw decoded QR string to the backend for validation.
 * Backend response shapes (see ticket.controller.ts -> validateTicketQrCode):
 *  - 200 { success: true, message: 'Ticket validated successfully', data }      -> first scan, now USED
 *  - 200 { success: true, message: 'Ticket has already been validated', data }  -> already USED before
 *  - 400 { success: false, message: '...' }  -> wrong booking/seat in payload, or CANCELLED ticket
 *  - 404 { success: false, message: 'Ticket not found' }
 */
export const validateTicket = async (qrData: string): Promise<TicketValidationResult> => {
  const token = await getAuthToken();

  try {
    const response = await axios.post(
      `${API_URL}/tickets/validate`,
      { qrData },
      {
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
        },
      }
    );

    const body = response.data as { success: boolean; message: string; data?: TicketValidationData };

    return {
      success: body.success,
      message: body.message,
      data: body.data,
      isNewlyValidated: body.success && body.message === 'Ticket validated successfully',
    };
  } catch (error: any) {
    const message =
      error?.response?.data?.message || error?.message || 'Failed to validate ticket';
    return {
      success: false,
      message,
      data: error?.response?.data?.data,
      isNewlyValidated: false,
    };
  }
};