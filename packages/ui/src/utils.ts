import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Combina clases condicionales con `clsx` y resuelve colisiones de utilidades Tailwind mediante `tailwind-merge`.
 *
 * @param inputs - Listas, diccionarios o cadenas de clases CSS a fusionar.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
