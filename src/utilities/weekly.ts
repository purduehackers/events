export type AlertOptions = {
  useHistory: boolean;
  workshops: boolean;
  shows: boolean;
};
export type AlertRequest =
  | { action: "request"; email: string }
  | { action: "status" | "stop" | "disable"; token: string }
  | ({ action: "save"; token: string } & AlertOptions);

export async function weekly(body: AlertRequest) {
  const res = await fetch("/api/weekly", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 400 ? "invalid" : "unavailable");
  return res.json() as Promise<AlertOptions & { active?: boolean }>;
}
