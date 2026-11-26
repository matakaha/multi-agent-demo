import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { PermissionHandler } from "@github/copilot-sdk";

export function projectReadOnly(root: string): PermissionHandler {
  const project = realpathSync(root);
  return (request) => {
    if (request.kind !== "read" || request.managedApprovalRequired || request.requestSandboxBypass) {
      return { kind: "denied-by-rules", rules: [] };
    }
    try {
      const target = realpathSync(resolve(project, request.path));
      const path = relative(project, target);
      if (path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path)) {
        return { kind: "approve-once" };
      }
    } catch (error) {
      console.error("読み取り対象を確認できませんでした:", error);
    }
    return { kind: "denied-by-rules", rules: [] };
  };
}
