import type { ClientMessage, ServerMessage } from "./types";

export type MessageHandler = (msg: ServerMessage) => void;
export type StatusHandler = (status: "connecting" | "open" | "closed") => void;

export class GameSocket {
  private ws: WebSocket | null = null;
  private url: string;
  private onMessage: MessageHandler;
  private onStatus: StatusHandler;

  constructor(url: string, onMessage: MessageHandler, onStatus: StatusHandler) {
    this.url = url;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
  }

  connect(): void {
    this.onStatus("connecting");
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => this.onStatus("open");
    ws.onclose = () => this.onStatus("closed");
    ws.onerror = () => this.onStatus("closed");
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        this.onMessage(msg);
      } catch {
        // ignore malformed
      }
    };
  }

  get ready(): boolean {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  send(msg: ClientMessage): void {
    if (!this.ready || !this.ws) return;
    this.ws.send(JSON.stringify(msg));
  }
}
