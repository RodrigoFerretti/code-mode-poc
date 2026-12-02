import { z } from "zod";
import { fail } from "./fail.ts";

const schema = z.object({
  SPEC: z.string(),
  API_BASE_URL: z.url(),
  READ_ONLY: z.enum(["true", "false"]).transform((arg) => arg === "true"),
});

const result = schema.safeParse(process.env);

if (!result.success) {
  const issues = result.error.issues.map(
    (issue) => `${issue.path.join(".")}: ${issue.message}`,
  );

  fail(`Invalid env: ${issues.join("; ")}`);
}

export const config = result.data;
