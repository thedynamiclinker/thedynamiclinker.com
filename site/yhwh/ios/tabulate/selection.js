// Select a contiguous passage in one part. A tap still belongs to the note editor.
(function (window) {
  'use strict';

  function attach(box, onRange) {
    var tab = box.id === 'tab', drag, marked = [], frame, blockClickUntil = 0;

    function noteAt(target) {
      if (!target || !box.contains(target)) return null;
      while (target && target !== box) {
        if (tab && target.index != null && !target.disabled) return target;
        if (!tab && target.hasAttribute('data-note') && target.hasAttribute('role')) return target;
        target = target.parentNode;
      }
      return null;
    }
    function index(n) { return tab ? n.index : +n.getAttribute('data-note'); }
    function part(n) {
      var name = n.getAttribute('data-part');
      return name === 'tone' ? null : name;
    }

    // Cache points in scrollable content coordinates once, only after a drag
    // starts. Tied noteheads can span several systems but share one index.
    function positions(d) {
      var origin = box.getBoundingClientRect().top - box.scrollTop;
      var nodes = box.querySelectorAll(tab ? '.note' : '.tone rect');
      var rows = {}, row, i;
      d.rows = [];
      d.notes = [];
      for (i = 0; i < nodes.length; i++) {
        var el = nodes[i], n = noteAt(el);
        if (!n) continue;
        var staff = tab ? el.parentNode : el.parentNode.parentNode;
        var key = tab ? staff.offsetTop : staff.getAttribute('transform');
        row = rows[key];
        if (!row) {
          var map = tab ? null : staff.getScreenCTM();
          var cy = map ? map.f + map.d * 20 : staff.getBoundingClientRect().top + staff.clientHeight / 2;
          row = rows[key] = {y:cy - origin, points:[]};
          d.rows.push(row);
        }
        if (part(n) !== d.part) continue;
        var rect = el.getBoundingClientRect(), id = index(n);
        row.points.push({x:(rect.left + rect.right) / 2, id:id});
        d.notes[id] = n;
      }
    }

    function nearest(d, bounds) {
      var direct = noteAt(document.elementFromPoint(d.x,d.y));
      if (direct) return part(direct) === d.part ? index(direct) : d.end;
      var row, y = d.y - bounds.top + box.scrollTop;
      d.rows.forEach(function(r) {
        if (!row || Math.abs(r.y-y) < Math.abs(row.y-y)) row = r;
      });
      var point;
      if (row) row.points.forEach(function(p) {
        if (!point || Math.abs(p.x-d.x) < Math.abs(point.x-d.x)) point = p;
      });
      return point ? point.id : d.end;
    }

    function unmark() {
      while (marked.length) marked.pop().classList.remove('phrase-selected');
    }
    function paint(d, end) {
      if (end === d.end && marked.length) return;
      d.end = end;
      unmark();
      for (var i = Math.min(d.anchor,end); i <= Math.max(d.anchor,end); i++) {
        if (!d.notes[i]) continue;
        d.notes[i].classList.add('phrase-selected');
        marked.push(d.notes[i]);
      }
    }

    // Follow a finger past the visible score, including when the bottom of
    // the score itself is below the phone's viewport.
    function update(scroll) {
      var d = drag, b = box.getBoundingClientRect();
      var top = Math.max(0,b.top), bottom = Math.min(window.innerHeight,b.bottom);
      var step = d.y < top+15 ? -5 : d.y > bottom-15 ? 5 : 0;
      if (step && Math.abs(d.y-d.y0) > 10) {
        var before = box.scrollTop, page = window.pageYOffset;
        if (scroll) {
          box.scrollTop += step;
          if (box.scrollTop === before && (step > 0 ? b.bottom > bottom : b.top < top)) {
            window.scrollBy(0,step);
            b = box.getBoundingClientRect();
          }
        }
        if (!frame && (!scroll || box.scrollTop !== before || page !== window.pageYOffset)) {
          frame = window.requestAnimationFrame(function() {frame = 0; if (drag) update(true);});
        }
      }
      paint(d, nearest(d,b));
    }

    function stop() {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      if (drag && drag.rows) blockClickUntil = Date.now() + 500;
      drag = null;
    }
    function clear() { stop(); unmark(); }
    function start(e) {
      if (e.isPrimary === false || (e.touches && e.touches.length > 1)) return clear();
      if (e.button && e.button !== 0) return;
      var mode = document.getElementById('rhythmMode'), n = noteAt(e.target);
      if (!n || (box.id==='tab' && mode && mode.getAttribute('aria-pressed') === 'true')) return;
      clear();
      blockClickUntil = 0;
      var p = e.touches ? e.touches[0] : e;
      drag = {id:e.pointerId, anchor:index(n), end:index(n), part:part(n),
        x0:p.clientX, y0:p.clientY};
    }
    function move(e) {
      if (!drag || drag.id !== e.pointerId) return;
      if (e.touches && e.touches.length > 1) return clear();
      var d = drag, p = e.changedTouches ? e.changedTouches[0] : e;
      d.x = p.clientX;
      d.y = p.clientY;
      if (!d.rows) {
        if (Math.abs(d.x-d.x0) < 6 && Math.abs(d.y-d.y0) < 6) return;
        positions(d);
      }
      if (e.cancelable) e.preventDefault();
      update(false);
    }
    function finish(e) {
      if (!drag || drag.id !== e.pointerId) return;
      var d = drag;
      if (d.rows) move(e);
      stop();
      if (d.anchor === d.end) return unmark();
      onRange(d.part, Math.min(d.anchor,d.end), Math.abs(d.anchor-d.end)+1);
    }

    function bind(down, motion, up, cancel) {
      box.addEventListener(down,start,false);
      window.addEventListener(motion,move,motion === 'touchmove' ? {passive:false} : false);
      window.addEventListener(up,finish,false);
      if (cancel) window.addEventListener(cancel,function() {if (drag) clear();},false);
    }
    if (window.PointerEvent) {
      bind('pointerdown','pointermove','pointerup','pointercancel');
      // Some mobile engines ignore touch-action on descendants of an SVG.
      // Claim touches starting on notes only, allowing scroll on blank space.
      box.addEventListener('touchmove',function(e) {
        if (drag && e.touches.length > 1) clear();
        if (drag && e.cancelable) e.preventDefault();
      },{passive:false});
    } else {
      bind('touchstart','touchmove','touchend','touchcancel');
      bind('mousedown','mousemove','mouseup');
    }
    box.addEventListener('click',function(e) {
      if (e.detail && Date.now() < blockClickUntil) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },true);
    window.addEventListener('blur',function() {if (drag) clear();});
    window.addEventListener('keydown',function(e) {if (drag && e.key === 'Escape') clear();});
    return {clear:clear};
  }
  window.PhraseSelect = {attach:attach};
}(window));
