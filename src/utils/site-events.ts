const dateFormatter = new Intl.DateTimeFormat('sk-SK', {
  timeZone: 'UTC',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export function formatEventDate(value: string) {
  const formatted = dateFormatter.format(new Date(value + 'T12:00:00Z'));
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function onRegistrationDeadline(value: string | undefined, update: () => void) {
  const deadline = Date.parse(value ?? '');
  if (!Number.isFinite(deadline) || deadline <= Date.now()) return;

  // Browsers limit a single timeout to a signed 32-bit millisecond delay.
  function schedule() {
    const remaining = deadline - Date.now();
    if (remaining <= 0) update();
    else window.setTimeout(schedule, Math.min(remaining, 2_147_483_647));
  }
  schedule();
}
