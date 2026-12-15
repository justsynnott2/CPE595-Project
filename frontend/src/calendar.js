/* Layout in local wall-clock minutes so dates and daylight-saving changes
   never shift events to a different time or day. */
window.PlannerCalendar = (() => {
  const D = window.PlannerDates;
  // A browser may still have the date helper from before the hourly calendar.
  const minutes = D.minutes ?? (time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
  const timeLabel = minute => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  const minutesNow = date => date.getHours() * 60 + date.getMinutes();
  const moveWeek = (week, offset) => D.add(D.monday(week), offset * 7);
  const weekDays = week => Array.from({ length: 7 }, (_, index) => D.add(D.monday(week), index));
  const timed = events => events.filter(event => Number.isFinite(event.start) && Number.isFinite(event.end) && event.end > event.start);

  function timeRange(events, nowMinute) {
    let start = 8 * 60;
    let end = 23 * 60;
    for (const event of timed(events)) {
      start = Math.min(start, Math.floor(event.start / 60) * 60);
      end = Math.max(end, Math.ceil(event.end / 60) * 60);
    }
    if (nowMinute != null) {
      start = Math.min(start, Math.floor(nowMinute / 60) * 60);
      end = Math.max(end, (Math.floor(nowMinute / 60) + 1) * 60);
    }
    return { start, end };
  }

  function position(event, range) {
    const span = range.end - range.start;
    return { top: 100 * (event.start - range.start) / span, height: 100 * (event.end - event.start) / span };
  }

  // Each connected group of overlapping events shares its own lane count.
  // A lane can be reused as soon as its previous event ends.
  function lanes(events) {
    const sorted = timed(events).sort((a, b) => a.start - b.start || b.end - a.end);
    const result = [];
    let group = [];
    let laneEnds = [];
    let groupEnd = -1;
    const flush = () => group.forEach(event => result.push({ ...event, laneCount: laneEnds.length }));
    for (const event of sorted) {
      if (event.start >= groupEnd) {
        flush();
        group = [];
        laneEnds = [];
        groupEnd = event.end;
      }
      let lane = laneEnds.findIndex(end => end <= event.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = event.end;
      groupEnd = Math.max(groupEnd, event.end);
      group.push({ ...event, lane });
    }
    flush();
    return result;
  }

  return { timeLabel, minutes, minutesNow, moveWeek, weekDays, timeRange, position, lanes };
})();
