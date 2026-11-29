"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Splash, useSession } from "@/components/providers";

export default function Home() {
  const session = useSession();
  const router = useRouter();
  useEffect(() => {
    if (session.status === "signed-out") router.replace("/login");
    else if (session.status === "needs-store") router.replace("/onboarding");
    else if (session.status === "revoked") router.replace("/onboarding?revoked=1");
    else if (session.status === "ready") router.replace(session.role === "OWNER" ? "/owner" : "/helper");
  }, [session.status, session.role, router]);
  return <Splash />;
}
