// An AI like Claude: it finds out by itself how to sign in, sends the person to say yes, and calls tools.
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientInformationMixed,
  type OAuthClientProvider,
  type OAuthTokens,
} from '@modelcontextprotocol/client';
import type { Page } from '@playwright/test';

const HERE = 'http://localhost:3100';
/** What the site calls itself without NEXT_PUBLIC_SITE_URL. */
const SITE = 'http://localhost:3000';
/** Nobody listens there: the browser is stopped on its way. */
const CALLBACK = 'https://ai.example.com/callback';

export class TestAi {
  tokens?: OAuthTokens;
  private client?: Client;
  private info?: OAuthClientInformationMixed;
  private verifier = '';
  private goTo?: URL;

  constructor(readonly name: string) {}

  private transport() {
    const provider: OAuthClientProvider = {
      redirectUrl: CALLBACK,
      clientMetadata: {
        client_name: this.name,
        redirect_uris: [CALLBACK],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      clientInformation: () => this.info,
      saveClientInformation: (info) => void (this.info = info),
      tokens: () => this.tokens,
      saveTokens: (tokens) => void (this.tokens = tokens),
      redirectToAuthorization: (url) => void (this.goTo = url),
      saveCodeVerifier: (verifier) => void (this.verifier = verifier),
      codeVerifier: () => this.verifier,
      validateResourceURL: async () => new URL('/mcp', SITE),
    };
    return new StreamableHTTPClientTransport(new URL('/mcp', HERE), {
      authProvider: provider,
      fetch: (url, init) => fetch(String(url).replace(SITE, HERE), init),
    });
  }

  /** Asks to connect. Returns the page where the person says yes. */
  async ask(): Promise<string> {
    const transport = this.transport();
    try {
      await new Client({ name: this.name, version: '1' }).connect(transport);
    } catch (e) {
      if (!(e instanceof UnauthorizedError)) throw e;
    }
    if (!this.goTo) throw new Error('It was not asked to sign in');
    const answer = await fetch(this.goTo, { redirect: 'manual' });
    const page = new URL(answer.headers.get('location') ?? '');
    return page.pathname + page.search;
  }

  /** Presses a button on that page, and goes back to the AI with the answer. */
  async answer(page: Page, button: string | RegExp): Promise<URLSearchParams> {
    const back = page.waitForRequest((r) => r.url().startsWith(CALLBACK));
    await page.route(`${CALLBACK}**`, (route) => route.fulfill({ body: 'Back at the AI' }));
    await page.getByRole('button', { name: button }).click();
    return new URL((await back).url()).searchParams;
  }

  async connect(answer: URLSearchParams) {
    await this.transport().finishAuth(answer);
    this.client = new Client({ name: this.name, version: '1' });
    await this.client.connect(this.transport());
  }

  async tools() {
    return (await this.client!.listTools()).tools;
  }

  /** What a tool answers: the words, and what they say when that is JSON. */
  async call(name: string, args: Record<string, unknown> = {}) {
    const result = await this.client!.callTool({ name, arguments: args });
    const content = result.content as { type: string; text?: string }[];
    const words = content.find((c) => c.type === 'text')?.text ?? '';
    let data: unknown = words;
    try {
      data = JSON.parse(words);
    } catch {
      // Words only.
    }
    return {
      failed: result.isError === true,
      words,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each tool has its own shape
      data: data as any,
      picture: content.some((c) => c.type === 'image'),
    };
  }
}
