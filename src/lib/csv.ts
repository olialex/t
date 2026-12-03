/**
 * LECTOR DE CSV (también sirve para texto pegado desde Excel o Google Sheets).
 *  - Detecta solo el separador: coma, punto y coma (Excel en español), tabulador (pegar desde una hoja) o barra |.
 *  - Entiende comillas ("Camiseta ""XL"""), saltos de línea dentro de una celda y el BOM de Excel.
 *  - Ignora las filas totalmente vacías.
 * Es TypeScript puro (sin navegador), por eso se prueba con tests.
 */

const DELIMITERS = [',', ';', '\t', '|'] as const;

/** Cuenta los separadores de la primera línea que no están entre comillas y elige el más frecuente. */
export function detectDelimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    else if (!inQuotes && counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
  }
  let best = ',';
  let max = 0;
  for (const [d, n] of counts) {
    if (n > max) {
      best = d;
      max = n;
    }
  }
  return best;
}

export interface ParsedCsv {
  delimiter: string;
  rows: string[][];
  /** Número de línea real del archivo donde empieza cada fila (para avisar "fila 14"). */
  lines: number[];
  /** true si una comilla quedó sin cerrar (el archivo está dañado). */
  unclosedQuote: boolean;
}

export function parseCsv(input: string, delimiter?: string): ParsedCsv {
  const text = input.replace(/^﻿/, '');
  const sep = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  let touched = false; // la fila actual tiene algo (aunque sea una celda vacía entre separadores)

  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== '')) {
      rows.push(row);
      lines.push(rowLine);
    }
    row = [];
    touched = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else inQuotes = false;
      } else {
        if (ch === '\n') line += 1;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') {
      inQuotes = true;
      touched = true;
    } else if (ch === sep) {
      endCell();
      touched = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      if (touched || cell !== '') endRow();
      line += 1;
      rowLine = line;
    } else {
      if (!touched && cell === '') rowLine = line;
      cell += ch;
      touched = true;
    }
  }
  if (touched || cell !== '') endRow();
  return { delimiter: sep, rows, lines, unclosedQuote: inQuotes };
}

/** Escribe una celda para un CSV (con comillas si hace falta). */
export function csvCell(value: string, delimiter = ';'): string {
  return /["\n\r]/.test(value) || value.includes(delimiter) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: string[][], delimiter = ';'): string {
  return rows.map((r) => r.map((c) => csvCell(c, delimiter)).join(delimiter)).join('\r\n') + '\r\n';
}
