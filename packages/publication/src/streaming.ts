import crypto from "node:crypto";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import zlib from "node:zlib";
import { PublicationError } from "./types.js";

/** Metadatos resultantes al comprimir y calcular SHA-256 de un archivo por streaming. */
export interface StreamedArtifact {
  readonly sha256: string;
  readonly sourceBytes: number;
  readonly compressedBytes: number;
}

/**
 * Comprime `sourceFile` con gzip de máxima compresión calculando el SHA-256 sin cargar el archivo completo en memoria.
 *
 * @param sourceFile - Ruta del archivo SQLite origen.
 * @param compressedFile - Ruta de destino exclusiva `.db.gz` para la salida comprimida.
 * @param signal - Señal de cancelación propagada al `pipeline` de streams.
 * @returns SHA-256 de la fuente original y tamaños antes/después de comprimir.
 */
export async function gzipAndHashFile(
  sourceFile: string,
  compressedFile: string,
  signal: AbortSignal,
): Promise<StreamedArtifact> {
  const digest = crypto.createHash("sha256");
  let sourceBytes = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      sourceBytes += chunk.length;
      digest.update(chunk);
      callback(null, chunk);
    },
  });
  try {
    await pipeline(
      fs.createReadStream(sourceFile),
      meter,
      zlib.createGzip({ level: zlib.constants.Z_BEST_COMPRESSION }),
      // Crea destino con flag "wx" para no sobrescribir artefactos staging preexistentes.
      fs.createWriteStream(compressedFile, { flags: "wx" }),
      { signal },
    );
    const compressedBytes = (await fs.promises.stat(compressedFile)).size;
    return Object.freeze({ sha256: digest.digest("hex"), sourceBytes, compressedBytes });
  } catch (error) {
    await fs.promises.rm(compressedFile, { force: true }).catch(() => undefined);
    if (signal.aborted)
      throw new PublicationError("PUBLICATION_CANCELLED", "Se canceló la preparación.");
    throw error;
  }
}
