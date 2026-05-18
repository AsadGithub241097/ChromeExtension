import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { apiJson } from "../services/api";
import { useAuthStore } from "../store/authStore";

export function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  useEffect(() => {
    const token = params.get("token");
    if (!token) {
      toast.error("Missing token");
      navigate("/login", { replace: true });
      return;
    }
    (async () => {
      try {
        const me = await apiJson<{ sub: string; email: string }>("/auth/me", { token, method: "GET" });
        setSession(token, { id: me.sub, email: me.email });
        toast.success("Signed in with Google");
      } catch {
        toast.error("Could not verify session");
      } finally {
        navigate("/", { replace: true });
      }
    })();
  }, [navigate, params, setSession]);

  return <div className="text-center text-slate-600 dark:text-slate-400">Completing sign-in…</div>;
}
