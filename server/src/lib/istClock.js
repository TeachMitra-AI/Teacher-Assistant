// The server's wall clock in India Standard Time. The Coach welcome screen picks its festival greeting from this, not
// from the device clock, so changing a phone's date cannot unlock a date-based greeting early. Intl does the UTC -> IST
// conversion (IST has no DST), so the process timezone (TZ) is irrelevant.

const IST_TIMEZONE = 'Asia/Kolkata';

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

function getIstNow(now = new Date()) {
  const parts = {};
  for (const { type, value } of formatter.formatToParts(now)) parts[type] = Number(value);
  return {
    timezone: IST_TIMEZONE,
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour,
    minute: parts.minute,
  };
}

module.exports = { getIstNow, IST_TIMEZONE };
