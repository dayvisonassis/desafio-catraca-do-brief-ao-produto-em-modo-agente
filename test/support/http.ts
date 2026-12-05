// Harness da suíte de integração: requisições HTTP reais, sem seguir redirecionamentos.

export interface RequestOptions {
  method?: string;
  /** Corpo de formulário (`application/x-www-form-urlencoded`). */
  form?: Record<string, string>;
  /** Corpo JSON (`application/json`). */
  json?: unknown;
  /** Corpo cru, com o `Content-Type` que vier em `headers`. */
  body?: string;
  headers?: Record<string, string>;
  /** Valor do cabeçalho `Cookie`, ex.: o retorno de `loginCookie()`. */
  cookie?: string;
}

export interface HttpResponse {
  status: number;
  headers: Headers;
  text: string;
  /** Cabeçalho `Location` (redirecionamentos 3xx), ou `null`. */
  location: string | null;
  /** `JSON.parse` do corpo; lança se o corpo não for JSON. */
  json(): unknown;
}

export async function request(baseUrl: string, path: string, options: RequestOptions = {}): Promise<HttpResponse> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  let body: string | undefined = options.body;
  if (options.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(options.form).toString();
  } else if (options.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.json);
  }
  if (options.cookie) headers.cookie = options.cookie;

  const response = await fetch(new URL(path, baseUrl), {
    method: options.method ?? (body === undefined ? 'GET' : 'POST'),
    headers,
    body,
    redirect: 'manual',
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    text,
    location: response.headers.get('location'),
    json: () => JSON.parse(text),
  };
}

/** Extrai `nome=valor` do cookie de sessão de uma resposta (para reenviar em `cookie`). */
export function sessionCookieFrom(response: HttpResponse, name = 'catraca_session'): string | null {
  for (const header of response.headers.getSetCookie()) {
    const [pair] = header.split(';');
    if (pair?.startsWith(`${name}=`) && pair.length > name.length + 1) return pair;
  }
  return null;
}
