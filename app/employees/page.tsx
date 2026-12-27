import { redirect } from "next/navigation";

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ employee?: string | string[] }>;
}) {
  const { employee } = await searchParams;
  const id = Array.isArray(employee) ? employee[0] : employee;
  redirect(id ? `/staff?employee=${encodeURIComponent(id)}` : "/staff");
}
