export interface NormalizedMessage {
  from: string          // E.164 mobile number, no '+'
  messageId: string
  type: 'text' | 'button_reply' | 'list_reply' | 'image'
  text?: string
  buttonId?: string
  listId?: string
  mediaId?: string
  mimeType?: string
  timestamp: number
}

export interface Button { id: string; title: string }
export interface ListRow { id: string; title: string; description?: string }
export interface ListSection { title: string; rows: ListRow[] }

export type OutboundMessage =
  | { kind: 'text'; body: string }
  | { kind: 'buttons'; body: string; buttons: Button[] }
  | { kind: 'list'; header: string; body: string; button: string; sections: ListSection[] }
  | { kind: 'document'; buffer: Buffer; filename: string; caption?: string }
