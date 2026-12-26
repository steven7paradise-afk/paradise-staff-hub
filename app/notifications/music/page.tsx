import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import Review from "./review";
export default async function MusicReviewPage() {
  const user = (await auth())?.user;
  if (!user?.id || !["ZERO", "SUPER_ADMIN", "ADMIN"].includes(user.role ?? ""))
    redirect("/notifications");
  return <Review />;
}
