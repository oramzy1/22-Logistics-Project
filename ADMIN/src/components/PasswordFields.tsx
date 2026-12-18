import { useId, useState } from "react";
import { Check, Eye, EyeOff } from "lucide-react";
import { PASSWORD_RULES } from "@/lib/security";

const inputClass =
  "h-10 w-full px-3 rounded-md border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring/40 disabled:opacity-60";

export function LabeledInput({ label, ...props }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      <input {...props} className={inputClass} />
    </label>
  );
}

export function PasswordInput({ label, value, onChange, autoComplete }: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: "current-password" | "new-password";
}) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium" htmlFor={id}>{label}</label>
      <div className="relative">
        <input
          id={id}
          type={show ? "text" : "password"}
          required
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputClass} pr-10`}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

/** New password, confirmation and the live list of rules. */
export function NewPasswordFields({ password, confirm, onPassword, onConfirm }: {
  password: string; confirm: string; onPassword: (v: string) => void; onConfirm: (v: string) => void;
}) {
  return (
    <>
      <PasswordInput label="New password" autoComplete="new-password" value={password} onChange={onPassword} />
      <ul className="grid grid-cols-2 gap-1 text-xs">
        {PASSWORD_RULES.map(([label, ok]) => (
          <li key={label} className={`flex items-center gap-1 ${ok(password) ? "text-success" : "text-muted-foreground"}`}>
            <Check className={`h-3 w-3 shrink-0 ${ok(password) ? "" : "opacity-30"}`} /> {label}
          </li>
        ))}
      </ul>
      <PasswordInput label="Confirm new password" autoComplete="new-password" value={confirm} onChange={onConfirm} />
      {confirm && confirm !== password && <p className="text-xs text-destructive">The passwords do not match</p>}
    </>
  );
}
