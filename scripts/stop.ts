// Emergency stop: buying stops and every position is sold at the next market check.
const res = await fetch(`${process.env.APP_BASE_URL!.trim().replace(/\/$/, "")}/api/admin`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-admin-secret": process.env.ADMIN_SECRET!.trim() },
  body: JSON.stringify({ action: "stop" }),
});
console.log(res.status, await res.text());

export {};
