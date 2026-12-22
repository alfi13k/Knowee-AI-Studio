export const languages = {
  en: "Angielski",
  pl: "Polski",
  es: "Hiszpański",
  de: "Niemiecki",
  fr: "Francuski",
  it: "Włoski",
  pt: "Portugalski",
  uk: "Ukraiński",
  cs: "Czeski",
  nl: "Niderlandzki",
  sv: "Szwedzki",
  ja: "Japoński",
  ko: "Koreański",
  zh: "Chiński",
  ar: "Arabski",
  tr: "Turecki",
};
export type Lang = keyof typeof languages;
export type Texts = Record<string, string>;
export type Unit = {
  id: string;
  kind: string;
  title: string;
  source: string;
  fields: Texts;
  labels: Texts;
  approved: boolean;
};
export type Local = {
  item: string;
  locale: Lang;
  revision: number;
  source: string;
  fields: Texts;
  origin: string;
  approved: boolean;
};
export type Panel = {
  locales: Lang[];
  items: Unit[];
  versions: Local[];
  jobs: {
    id: string;
    state: string;
    input: { item: string; locale: Lang; source: string; revision: number };
    result: Texts | null;
    note: string;
  }[];
  shipment: string;
  exportId: string | null;
  acceptedAt: string | null;
  cmsId: string | null;
  hash: string;
  issues: string[];
  included: string[];
  excluded: string[];
  spent: number;
};
