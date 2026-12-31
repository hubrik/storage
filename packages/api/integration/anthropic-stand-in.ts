// A small stand-in for the Claude API, so suggest-details can be tested without a key or a cost.
import { createServer, type Server } from 'node:http';

export type Asked = {
  model: string;
  messages: { content: { type: string; source?: { data: string } }[] }[];
};

export class AnthropicStandIn {
  private server?: Server;
  readonly asked: Asked[] = [];
  /** What the model answers next. */
  answer: unknown = {};
  /** Answers to give first, one for each question. */
  readonly queue: unknown[] = [];
  /** Answers from the question itself, before any of the above. */
  reply?: (asked: Asked) => unknown;
  stopReason = 'end_turn';
  /** Refuses every question this way instead of answering. */
  refuse?: { status: number; type: string; message: string };
  /** What it says it used. */
  usage: Record<string, unknown> = { input_tokens: 1, output_tokens: 1 };

  async start(port = 55396) {
    this.server = createServer((req, res) => {
      void (async () => {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const asked = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Asked;
        this.asked.push(asked);
        if (this.refuse) {
          const { status, type, message } = this.refuse;
          res.writeHead(status, {
            'content-type': 'application/json',
            connection: 'close',
            'x-should-retry': 'false',
          });
          res.end(JSON.stringify({ type: 'error', error: { type, message } }));
          return;
        }
        // An idle connection is closed by Node after about 6 seconds. A question sent on it at that
        // moment fails, so each answer closes its own.
        res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
        res.end(
          JSON.stringify({
            id: 'msg_standin',
            type: 'message',
            role: 'assistant',
            model: asked.model,
            content: [
              {
                type: 'text',
                text: JSON.stringify(this.reply?.(asked) ?? this.queue.shift() ?? this.answer),
              },
            ],
            stop_reason: this.stopReason,
            stop_sequence: null,
            usage: this.usage,
          }),
        );
      })();
    });
    await new Promise<void>((resolve) => this.server!.listen(port, '0.0.0.0', resolve));
  }

  async stop() {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }
}
