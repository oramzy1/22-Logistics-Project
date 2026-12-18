// Lucide's "Receipt" icon has a dollar sign in it; this is the same outline with ₦.
import { createLucideIcon } from "lucide-react-native";

export const NairaReceipt = createLucideIcon("NairaReceipt", [
  ["path", { d: "M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z", key: "outline" }],
  ["path", { d: "M9.5 16.5v-9l5 9v-9", key: "n" }],
  ["path", { d: "M7.5 10.75h9", key: "bar1" }],
  ["path", { d: "M7.5 13.25h9", key: "bar2" }],
]);
