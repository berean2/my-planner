/**
 * 나의 일정·할 일 앱과 구글 캘린더를 잇는 코드입니다.
 * script.google.com 의 내 계정 안에서만 돌아가고, 아래 KEY를 아는 기기의 요청만 처리합니다.
 * KEY가 들어간 이 코드를 다른 사람에게 보여 주지 마세요.
 */
var KEY = '__KEY__';
var VERSION = 1;
var OPEN = '[할 일]';
var DONE = '[할 일 완료]';
var TODO_REMINDERS = [10080, 1440]; // 1주 전, 1일 전 (분)

function doGet() {
  return ContentService.createTextOutput('연결 코드가 켜져 있어요. 이 주소를 앱에 붙여 넣어 주세요.');
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    if (KEY.length < 32 || req.key !== KEY) throw new Error('bad_key');
    var act = ACTIONS[req.action];
    if (!act) throw new Error('bad_action');
    out = { ok: true, version: VERSION, data: act(req) };
  } catch (err) {
    out = { ok: false, version: VERSION, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

var ACTIONS = {
  load: function (r) {
    var cal = CalendarApp.getDefaultCalendar();
    return {
      events: cal.getEvents(day_(r.from), day_(r.to)).map(json_),
      todos: cal.getEvents(day_(r.todoFrom), day_(r.todoTo), { search: '할 일' })
        .filter(function (ev) { return isTodo_(ev.getTitle()); }).map(json_)
    };
  },

  create: function (r) {
    var cal = CalendarApp.getDefaultCalendar();
    var f = r.event;
    var opt = { description: f.desc || '', location: f.place || '' };
    var title = f.todo ? OPEN + ' ' + f.name : f.name;
    var ev = f.allDay
      ? cal.createAllDayEvent(title, day_(f.start), day_(f.end), opt)
      : cal.createEvent(title, new Date(f.start), new Date(f.end), opt);
    if (f.todo) {
      ev.removeAllReminders();
      TODO_REMINDERS.forEach(function (m) { ev.addPopupReminder(m); });
      // 할 일 때문에 그 시간이 '바쁨'으로 잡히지 않게 한다. 실패해도 할 일은 이미 저장됨.
      try { ev.setTransparency(CalendarApp.EventTransparency.TRANSPARENT); } catch (err) {}
    }
    return json_(ev);
  },

  // 바꾼 항목만 받아서 고친다. 반복 일정은 고른 날짜의 것만 바뀐다.
  update: function (r) {
    var ev = find_(r.id, r.start);
    var p = r.patch;
    if ('name' in p || 'done' in p) {
      var now = split_(ev.getTitle());
      var name = 'name' in p ? p.name : now.name;
      var done = 'done' in p ? p.done : now.done;
      ev.setTitle(now.todo ? (done ? DONE : OPEN) + ' ' + name : name);
    }
    if ('desc' in p) ev.setDescription(p.desc);
    if ('place' in p) ev.setLocation(p.place);
    if (p.when) {
      if (p.when.allDay) ev.setAllDayDates(day_(p.when.start), day_(p.when.end));
      else ev.setTime(new Date(p.when.start), new Date(p.when.end));
    }
    return json_(ev);
  },

  remove: function (r) {
    find_(r.id, r.start).deleteEvent();
    return true;
  }
};

/** 'YYYY-MM-DD' → 그날 0시. 날짜의 끝(end)은 언제나 마지막 날의 다음 날이다. */
function day_(s) {
  var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s);
  if (!m) throw new Error('bad_date');
  return new Date(+m[1], m[2] - 1, +m[3]);
}
function ymd_(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}
function split_(t) {
  if (t.indexOf(DONE) === 0) return { todo: true, done: true, name: t.slice(DONE.length).trim() };
  if (t.indexOf(OPEN) === 0) return { todo: true, done: false, name: t.slice(OPEN.length).trim() };
  return { todo: false, done: false, name: t };
}
function isTodo_(t) { return split_(t).todo; }

function start_(ev) {
  return ev.isAllDayEvent() ? ymd_(ev.getAllDayStartDate()) : ev.getStartTime().getTime();
}
function json_(ev) {
  var t = split_(ev.getTitle() || '');
  var all = ev.isAllDayEvent();
  return {
    id: ev.getId(), allDay: all, start: start_(ev),
    end: all ? ymd_(ev.getAllDayEndDate()) : ev.getEndTime().getTime(),
    todo: t.todo, done: t.done, name: t.name,
    desc: ev.getDescription() || '', place: ev.getLocation() || '',
    repeat: ev.isRecurringEvent()
  };
}
/** 반복 일정은 날짜마다 id가 같아서 시작 시각까지 맞는 것을 찾는다. */
function find_(id, start) {
  var from = typeof start === 'string' ? day_(start) : new Date(start);
  var to = new Date(from.getTime() + (typeof start === 'string' ? 86400000 : 60000));
  var hit = CalendarApp.getDefaultCalendar().getEvents(from, to).filter(function (ev) {
    return ev.getId() === id && start_(ev) === start;
  })[0];
  if (!hit) throw new Error('not_found');
  return hit;
}
