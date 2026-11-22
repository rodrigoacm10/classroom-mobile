import { Platform } from 'react-native';

import { api } from '../lib/api-client';

export type StudentActiveSessionResponse = {
  session_id: string;
  subject_class_id: string;
  subject_class_name: string;
  discipline_name: string;
  opened_at: string;
  expires_at: string;
  duration_minutes?: number;
  room_id?: string | null;
  room_name?: string | null;
  already_confirmed?: boolean;
  record_id?: string | null;
  record_status?: AttendanceRecordStatus | null;
};

export type StudentSubjectClassResponse = {
  enrollment_id: string;
  subject_class_id: string;
  name: string;
  discipline_name: string;
  room_id?: string | null;
  room_name?: string | null;
  professor_id?: string | null;
  professor_name?: string | null;
  attendance_rate: number;
  status: string;
  total_sessions: number;
  absences_count: number;
};

export type StudentMetricsResponse = {
  total_classes: number;
  average_attendance_rate: number;
  at_risk_count: number;
  classes_count: number;
};

export type AttendanceSessionStatus = 'open' | 'closed' | 'cancelled';
export type AttendanceRecordStatus = 'regular' | 'irregular' | 'approved' | 'rejected';

/**
 * Uma chamada (sessão) da turma do aluno, com o registro dele quando existe.
 * `record_status` nulo em sessão encerrada significa falta.
 * Contrato proposto para o futuro GET /members/me/attendance-history.
 */
export type StudentAttendanceHistoryItem = {
  session_id: string;
  subject_class_id: string;
  subject_class_name: string;
  discipline_name: string;
  room_id?: string | null;
  room_name: string | null;
  opened_at: string;
  session_status: AttendanceSessionStatus;
  record_status: AttendanceRecordStatus | null;
  confirmed_at: string | null;
  record_id?: string | null;
};

/** GET /attendance-sessions/active/me */
export async function getStudentActiveSessions(): Promise<StudentActiveSessionResponse[]> {
  return api<StudentActiveSessionResponse[]>('/attendance-sessions/active/me');
}

/** GET /members/me/subject-classes */
export async function getStudentSubjectClasses(): Promise<StudentSubjectClassResponse[]> {
  return api<StudentSubjectClassResponse[]>('/members/me/subject-classes');
}

/** GET /members/me/metrics */
export async function getStudentMetrics(): Promise<StudentMetricsResponse> {
  return api<StudentMetricsResponse>('/members/me/metrics');
}

export type ConfirmAttendancePayload = {
  day_code: string;
  latitude: number;
  longitude: number;
  gps_accuracy_meters?: number | null;
  device_id?: string | null;
  device_info?: Record<string, unknown> | null;
  evidence_photo_url?: string | null;
};

export type EvidencePhotoFile = {
  uri: string;
  fileName: string;
  mimeType: string;
  base64?: string | null;
};

export type EvidencePhotoUploadResponse = {
  url: string;
};

function normalizeLocalUri(uri: string): string {
  if (Platform.OS === 'android' && !uri.startsWith('file://') && !uri.startsWith('content://')) {
    return `file://${uri}`;
  }
  return uri;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').replace(/[^A-Za-z0-9+/=]/g, '');
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(256);
  for (let i = 0; i < chars.length; i++) {
    lookup[chars.charCodeAt(i)] = i;
  }

  let bufferLength = Math.floor((clean.length * 3) / 4);
  if (clean.endsWith('==')) {
    bufferLength -= 2;
  } else if (clean.endsWith('=')) {
    bufferLength -= 1;
  }

  const bytes = new Uint8Array(bufferLength);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const encoded1 = lookup[clean.charCodeAt(i)];
    const encoded2 = lookup[clean.charCodeAt(i + 1)];
    const encoded3 = lookup[clean.charCodeAt(i + 2)];
    const encoded4 = lookup[clean.charCodeAt(i + 3)];

    bytes[p++] = (encoded1 << 2) | (encoded2 >> 4);
    if (p < bufferLength) {
      bytes[p++] = ((encoded2 & 15) << 4) | (encoded3 >> 2);
    }
    if (p < bufferLength) {
      bytes[p++] = ((encoded3 & 3) << 6) | (encoded4 & 63);
    }
  }
  return bytes;
}

async function readNativePhotoBytes(photo: EvidencePhotoFile): Promise<Uint8Array> {
  const cleanUri = normalizeLocalUri(photo.uri);

  try {
    const fileResponse = await fetch(cleanUri);
    if (fileResponse.ok) {
      const responseWithBytes = fileResponse as unknown as {
        bytes?: () => Promise<Uint8Array>;
      };
      const bytes =
        typeof responseWithBytes.bytes === 'function'
          ? await responseWithBytes.bytes()
          : new Uint8Array(await fileResponse.arrayBuffer());
      if (bytes.byteLength > 0) {
        return bytes;
      }
    }
  } catch {
    // Fallback para base64 quando o URI local não puder ser lido via fetch
  }

  if (photo.base64) {
    return base64ToUint8Array(photo.base64);
  }

  throw new Error('Não foi possível ler os bytes da foto de evidência selecionada.');
}

/**
 * POST multipart /subject-classes/{id}/attendance-sessions/{session_id}/evidence-photo
 * A API devolve a URL pública. A confirmação usa essa URL em evidence_photo_url.
 */
export async function uploadStudentEvidencePhoto(
  subjectClassId: string,
  sessionId: string,
  photo: EvidencePhotoFile,
): Promise<EvidencePhotoUploadResponse> {
  const body = new FormData();
  const fileName = photo.fileName || 'evidencia.jpg';
  const mimeType = photo.mimeType || 'image/jpeg';

  if (Platform.OS === 'web') {
    const fileResponse = await fetch(photo.uri);
    const blob = await fileResponse.blob();
    body.append('photo', blob, fileName);
  } else {
    const cleanUri = normalizeLocalUri(photo.uri);
    const fileBytes = await readNativePhotoBytes(photo);

    body.append('photo', {
      uri: cleanUri,
      name: fileName,
      type: mimeType,
      bytes: async () => fileBytes,
    } as unknown as Blob);
  }

  return api<EvidencePhotoUploadResponse>(
    `/subject-classes/${subjectClassId}/attendance-sessions/${sessionId}/evidence-photo`,
    {
      method: 'POST',
      body,
    },
  );
}

export type AttendanceRecordResponse = {
  id: string;
  session_id: string;
  tenant_member_id: string;
  confirmed_at: string;
  latitude: number;
  longitude: number;
  distance_meters: number;
  within_radius: boolean;
  gps_accuracy_meters?: number | null;
  record_status: AttendanceRecordStatus;
  irregularity_flags?: string[];
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  device_id?: string | null;
  evidence_photo_url?: string | null;
};

/** POST /subject-classes/{subject_class_id}/attendance-sessions/{session_id}/confirm */
export async function confirmStudentAttendance(
  subjectClassId: string,
  sessionId: string,
  payload: ConfirmAttendancePayload,
): Promise<AttendanceRecordResponse> {
  return api<AttendanceRecordResponse>(
    `/subject-classes/${subjectClassId}/attendance-sessions/${sessionId}/confirm`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

