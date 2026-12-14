/** Wall-clock parts in a given time zone. */
function parts(d: Date, timeZone: string) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

export const et = (d: Date) => parts(d, "America/New_York");
export const ist = (d: Date) => parts(d, "Asia/Kolkata");

export const toMinutes = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** "Wed 16 Dec" for a YYYY-MM-DD date. */
export const shortDate = (isoDate: string) => {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
  return `${f({ weekday: "short" })} ${f({ day: "numeric" })} ${f({ month: "short" })}`;
};

export const clock = (d: Date, timeZone: "America/New_York" | "Asia/Kolkata") =>
  d.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).replace("AM", "am").replace("PM", "pm");

export interface TradingDay {
  date: string;
  open: string;
  close: string;
}

export interface Session {
  isOpen: boolean;
  isTradingDay: boolean;
  today: string;
  now: string;
  close: string;
}

export function session(now: Date, calendar: TradingDay[]): Session {
  const { date, time } = et(now);
  const day = calendar.find((d) => d.date === date);
  return {
    isOpen: !!day && time >= day.open && time < day.close,
    isTradingDay: !!day,
    today: date,
    now: time,
    close: day?.close ?? "16:00",
  };
}
