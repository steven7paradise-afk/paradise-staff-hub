import type { ReactNode } from "react";
import styles from "./staff-header.module.css";

export function StaffHeader({ children }: { children: ReactNode }) {
  return <div className={styles.bar}>{children}</div>;
}
