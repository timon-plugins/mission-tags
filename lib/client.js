// Browser half of the mission-tags plugin. React and @timon/* come from the
// platform: never bundle them.
//
// Placeholder card: the real widget (filters, list, archives) is built in a
// later phase. It already proves the host routes answer for the signed-in user.

import React from 'react'

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>'

/** @param {any} ctx  Timon ClientContext */
export function apply(ctx) {
  function MissionTagsWidget() {
    const [state, setState] = React.useState({ loading: true, count: 0, error: false })
    React.useEffect(() => {
      let active = true
      ctx
        .api('tags')
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
        .then((body) => {
          if (active) setState({ loading: false, count: Array.isArray(body.tags) ? body.tags.length : 0, error: false })
        })
        .catch(() => {
          if (active) setState({ loading: false, count: 0, error: true })
        })
      return () => {
        active = false
      }
    }, [])
    const text = state.loading
      ? 'Loading…'
      : state.error
        ? 'Mission tags is unavailable.'
        : `${state.count} tag${state.count === 1 ? '' : 's'}`
    return React.createElement(
      'section',
      { style: { padding: 12, display: 'grid', gap: 4 } },
      React.createElement('strong', null, 'Mission tags'),
      React.createElement('span', { role: 'status' }, text),
    )
  }

  return ctx.slots.register({ slot: 'cockpit.widget', widget: { title: 'Mission tags', icon: ICON } }, MissionTagsWidget)
}
