type WorkerIdentity = { id: string; name: string };

function nameParts(name: string) {
  return name.split("|")[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
}

/** A reassignment concerns one booking; it cannot establish another person's identity. */
export function canLearnAppointmentStaffAlias(
  source: WorkerIdentity,
  selected: WorkerIdentity,
  roster: WorkerIdentity[],
) {
  if (!source.id || source.id === selected.id || roster.some(worker => worker.id === source.id)) return false;
  const parts = nameParts(source.name);
  if (!parts.some(part => part.length > 1) || /^(staff disponibile|staff assente paradise|non assegnat[oi])$/.test(parts.join(" "))) return false;

  const exact = roster.filter(worker => nameParts(worker.name).join(" ") === parts.join(" "));
  if (exact.length) return exact.length === 1 && exact[0].id === selected.id;

  const candidates = roster.filter(worker => {
    const remaining = nameParts(worker.name);
    return parts.every(part => {
      const index = remaining.findIndex(candidate => candidate === part || (part.length === 1 && candidate.startsWith(part)));
      if (index < 0) return false;
      remaining.splice(index, 1);
      return true;
    });
  });
  return candidates.length === 1 && candidates[0].id === selected.id;
}
