import { useSyncExternalStore } from "react";
import { ENGLISH } from "./messages.en";

export type Language = "ar" | "en";
const storageKey = "warsha-language";
let language: Language = "ar";
const listeners = new Set<() => void>();

export function currentLanguage(): Language {
  return typeof document === "undefined" ? "ar" : language;
}

export function setLanguage(next: Language) {
  if (typeof document === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, next);
  } catch {
    /* storage can be disabled */
  }
  if (language === next) return;
  language = next;
  document.documentElement.lang = next;
  document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
  for (const notify of listeners) notify();
}

export function restoreLanguage() {
  try {
    if (window.localStorage.getItem(storageKey) === "en") setLanguage("en");
  } catch {
    /* storage can be disabled */
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

export function useLanguage() {
  return useSyncExternalStore(subscribe, currentLanguage, () => "ar" as const);
}

export function translate<T>(value: T, ...values: unknown[]): T {
  return translateIn(currentLanguage(), value, ...values);
}

export function translateIn<T>(language: Language, value: T, ...values: unknown[]): T {
  if (typeof value !== "string") return value;
  const key = value.trim().replace(/\s+/g, " ");
  const rendered =
    language === "en" && Object.hasOwn(ENGLISH, key)
      ? value.replace(value.trim(), ENGLISH[key]!)
      : value;
  return (
    values.length
      ? rendered.replace(/\{(\d+)\}/g, (placeholder, index: string) => {
          const at = Number(index);
          return at < values.length ? String(values[at]) : placeholder;
        })
      : rendered
  ) as T;
}
