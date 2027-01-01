/* The tests that run in the app right now, in one place (1.1.2027), for the reports that check them.
   A test that starts gets a line here in the same change that switches it on; a test that is closed loses its line.

     name   the test's name in app.js (AB) and on the events exp_assigned / exp_exposed (app 0.90+)
     title  what Jonathan calls it
     prop   the property every event of a device in the test carries
     b      the name of the new group (the other one is always 'base')
     share  the part of the people that should get the new group
     since  when it was switched on, Israel time
     key    config key of the draw (a new key is a new draw) */
'use strict';

module.exports = [
  { name: 'calc', title: 'מסלול המחשבון', prop: 'calc', b: 'path', share: 0.5, since: '2027-01-01 10:02', key: 'calc1' },
  { name: 'ask1', title: 'הצעת תזכורת אחת מוכנה', prop: 'ask1', b: 'one', share: 0.5, since: '2027-01-01 09:11', key: 'ask1' },
  { name: 'back', title: 'מסך "עוד שיעור" לחוזרים', prop: 'back', b: 'new', share: 0.5, since: '2026-12-19 23:35', key: 'back1' },
  { name: 'copy', title: 'נוסח ההתראות', prop: 'rem_copy', b: 'new', share: 0.5, since: '2026-12-19 23:45', key: 'copy1' }
];
