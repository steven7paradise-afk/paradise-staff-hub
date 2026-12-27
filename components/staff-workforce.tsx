import { Field } from "./ui";

type Employee = {
  name: string;
  active: boolean;
  location: string;
  mansione: string;
  birthDate: string;
  fiscalCode: string;
  contractStart: string;
  contractEnd: string;
  iban?: string;
  workforceData?: WorkforceData;
};

export type WorkforceData = {
  firstName?: string;
  lastName?: string;
  birthCity?: string;
  birthProvince?: string;
  residenceAddress?: string;
  residenceCap?: string;
  residenceCity?: string;
  residenceProvince?: string;
  bic?: string;
  personalEmail?: string;
  employmentType?: string;
  contractLevel?: string;
  jobTitle?: string;
  workforceNotes?: string;
  workLocation?: string;
};

const WORKFORCE_COLUMNS: Array<{ key: keyof WorkforceData | "fiscalCode" | "birthDate" | "iban" | "contractStart" | "contractEnd" | "fallbackJobTitle" | "fallbackWorkLocation"; label: string }> = [
  { key: "firstName", label: "Nome" },
  { key: "lastName", label: "Cognome" },
  { key: "fiscalCode", label: "Codice fiscale" },
  { key: "birthCity", label: "Comune nascita" },
  { key: "birthProvince", label: "Provincia nascita" },
  { key: "birthDate", label: "Data di nascita" },
  { key: "residenceAddress", label: "Indirizzo residenza" },
  { key: "residenceCap", label: "CAP residenza" },
  { key: "residenceCity", label: "Comune residenza" },
  { key: "residenceProvince", label: "Provincia residenza" },
  { key: "iban", label: "IBAN" },
  { key: "bic", label: "BIC" },
  { key: "personalEmail", label: "Email personale" },
  { key: "contractStart", label: "Data inizio rapporto di lavoro" },
  { key: "contractEnd", label: "Scadenza contratto" },
  { key: "employmentType", label: "Tipo rapporto di lavoro" },
  { key: "contractLevel", label: "Livello contrattuale" },
  { key: "fallbackJobTitle", label: "Job title / Mansione" },
  { key: "workforceNotes", label: "Note" },
  { key: "fallbackWorkLocation", label: "Sede di lavoro" },
];

const WORKFORCE_HELP = [
  'Completo anche di "secondo nome" se presente',
  'Completo anche di "secondo cognome" se presente',
  "",
  "Se ESTERO, indicare lo Stato Estero",
  "Sigla (es. MI). Se ESTERO, indica EE",
  "Formato (es. 20/05/1980)",
  "Via e numero civico",
  "",
  "",
  "Sigla (es. MI)",
  "IBAN su cui il dipendente riceverà lo stipendio.",
  "Obbligatorio per banca estera",
  "Mail personale per Jet HR. Non mettere email aziendale",
  "Data assunzione",
  "Se tempo determinato, apprendistato o tirocinio",
  "Es. indeterminato, determinato, tirocinio, apprendistato, collaborazione",
  "Es. primo livello commercio: 1",
  "Es. Product Manager",
  "Accordi su netti, premi fissi, detrazioni o aggiornamenti cedolino",
  "Nome sede come indicato in onboarding",
];

function splitEmployeeName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] || "", lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts.at(-1) || "" };
}

function formatExcelDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("it-IT");
}

function workforceValue(employee: Employee, key: (typeof WORKFORCE_COLUMNS)[number]["key"]) {
  const workforce = employee.workforceData || {};
  const splitName = splitEmployeeName(employee.name);
  const valueMap: Record<string, string> = {
    firstName: workforce.firstName || splitName.firstName,
    lastName: workforce.lastName || splitName.lastName,
    fiscalCode: employee.fiscalCode || "",
    birthCity: workforce.birthCity || "",
    birthProvince: (workforce.birthProvince || "").toUpperCase(),
    birthDate: formatExcelDate(employee.birthDate),
    residenceAddress: workforce.residenceAddress || "",
    residenceCap: workforce.residenceCap || "",
    residenceCity: workforce.residenceCity || "",
    residenceProvince: (workforce.residenceProvince || "").toUpperCase(),
    iban: employee.iban || "",
    bic: (workforce.bic || "").toUpperCase(),
    personalEmail: workforce.personalEmail || "",
    contractStart: formatExcelDate(employee.contractStart),
    contractEnd: formatExcelDate(employee.contractEnd),
    employmentType: workforce.employmentType || "",
    contractLevel: workforce.contractLevel || "",
    fallbackJobTitle: workforce.jobTitle || employee.mansione || "",
    workforceNotes: workforce.workforceNotes || "",
    fallbackWorkLocation: workforce.workLocation || employee.location || "",
  };
  return valueMap[String(key)] || "";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function exportWorkforceExcel(employees: Employee[]) {
  const rows = employees.filter((employee) => employee.active);
  const header = WORKFORCE_COLUMNS.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("");
  const help = WORKFORCE_HELP.map((item) => `<td>${escapeHtml(item)}</td>`).join("");
  const body = rows.map((employee) => (
    `<tr>${WORKFORCE_COLUMNS.map((column) => `<td>${escapeHtml(workforceValue(employee, column.key))}</td>`).join("")}</tr>`
  )).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8" /></head><body><table border="1"><thead><tr>${header}</tr><tr>${help}</tr></thead><tbody>${body}</tbody></table></body></html>`;
  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `Dati_forza_lavoro_compilato_${stamp}.xls`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function WorkforceFields({value = {}, onChange}: {
  value?: WorkforceData;
  onChange: (value: WorkforceData) => void;
}) {
  return (
    <details className="col-span-full rounded-[22px] border border-pink-100 bg-white p-5 dark:border-white/10 dark:bg-neutral-900">
      <summary className="cursor-pointer text-sm font-bold text-neutral-900 dark:text-white">Dati forza lavoro · Excel</summary>
      <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-300">Date, codice fiscale e IBAN provengono dalla scheda. Compila qui i dati aggiuntivi per l’esportazione.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {WORKFORCE_COLUMNS.map(column => {
          const key = column.key === "fallbackJobTitle" ? "jobTitle" : column.key === "fallbackWorkLocation" ? "workLocation" : column.key;
          if (key === "birthDate" || key === "contractStart" || key === "contractEnd" || key === "iban" || key === "fiscalCode") return null;
          return (
            <label key={key} className="grid gap-1 text-xs font-semibold">
              {column.label}
              <Field type={key === "personalEmail" ? "email" : "text"} value={value[key] ?? ""}
                onChange={event => onChange({...value, [key]: event.target.value})} />
            </label>
          );
        })}
      </div>
    </details>
  );
}
