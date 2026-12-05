// Datas no horário de São Paulo. America/Sao_Paulo não tem horário de verão desde 2019, então o
// deslocamento é fixo em UTC−03:00: nada aqui depende dos dados de fuso do ICU da imagem.

const OFFSET_MS = -3 * 60 * 60 * 1000;

const ISO_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const BR_LOCAL = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/;

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function localParts(value: string): LocalParts | null {
  const iso = ISO_LOCAL.exec(value);
  if (iso) {
    const [, year, month, day, hour, minute, second] = iso;
    return {
      year: Number(year),
      month: Number(month),
      day: Number(day),
      hour: Number(hour),
      minute: Number(minute),
      second: Number(second ?? '0'),
    };
  }
  const br = BR_LOCAL.exec(value);
  if (br) {
    const [, day, month, year, hour, minute] = br;
    return { year: Number(year), month: Number(month), day: Number(day), hour: Number(hour), minute: Number(minute), second: 0 };
  }
  return null;
}

/**
 * Interpreta a data e hora de início digitada, no horário de São Paulo. Aceita
 * `AAAA-MM-DDTHH:MM` (valor do `datetime-local`), `AAAA-MM-DDTHH:MM:SS` e `DD/MM/AAAA HH:MM`.
 * Devolve `null` para formato desconhecido ou data que não existe no calendário (31/02).
 */
export function parseStartsAt(text: string): Date | null {
  const parts = localParts(text.trim());
  if (!parts) return null;
  const { year, month, day, hour, minute, second } = parts;
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return null;

  const asUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  // Date.UTC "corrige" 31/02 para 03/03 e anos de 0 a 99 para 1900+: só aceita o que voltou igual.
  if (asUtc.getUTCFullYear() !== year || asUtc.getUTCMonth() !== month - 1 || asUtc.getUTCDate() !== day) {
    return null;
  }
  return new Date(asUtc.getTime() - OFFSET_MS);
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/** O instante com os campos de calendário de São Paulo nos getters UTC. */
function inSaoPaulo(date: Date): Date {
  return new Date(date.getTime() + OFFSET_MS);
}

/** "05/12/2026 21:00", no horário de São Paulo. */
export function formatDateTime(date: Date): string {
  const local = inSaoPaulo(date);
  return (
    `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${pad(local.getUTCFullYear(), 4)} ` +
    `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
  );
}

/** "2026-12-05T21:00": valor do campo `datetime-local` no horário de São Paulo. */
export function toDateTimeLocalValue(date: Date): string {
  const local = inSaoPaulo(date);
  return (
    `${pad(local.getUTCFullYear(), 4)}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}` +
    `T${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
  );
}

/** O deslocamento fixo do módulo no formato do ISO 8601: "-03:00". */
function isoOffset(): string {
  const minutes = Math.abs(OFFSET_MS) / 60_000;
  const sign = OFFSET_MS < 0 ? '-' : '+';
  return `${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/**
 * "2026-12-05T21:00:00-03:00": o instante em ISO 8601 com o fuso, no horário de São Paulo, com
 * segundos e sem milissegundos (o `startsAt` da API de parceiros, F04).
 */
export function toIsoWithOffset(date: Date): string {
  return `${toDateTimeLocalValue(date)}:${pad(inSaoPaulo(date).getUTCSeconds())}${isoOffset()}`;
}
