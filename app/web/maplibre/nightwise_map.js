/*
 * NightWise web map bridge.
 *
 * A thin adapter around MapLibre GL JS used by the Flutter web build. The map
 * uses real OpenStreetMap raster tiles, desaturated to the NightWise "quiet
 * map" palette, and draws the backend's real route geometry as GeoJSON layers.
 * No route or safety data is invented here.
 */
(function () {
  'use strict';

  if (window.NightWiseMap) return;

  const maps = Object.create(null);
  const pendingInits = Object.create(null);
  const pendingStates = Object.create(null);

  const palette = {
    canvas: '#000000',
    ink: '#ffffff',
    accent: '#c6f36a',
    muted: '#858585',
  };

  const style = 'https://tiles.openfreemap.org/styles/dark';

  function markerElement(kind) {
    const el = document.createElement('div');
    el.className = 'nw-marker nw-marker-' + kind;
    const inner = document.createElement('span');
    el.appendChild(inner);
    return el;
  }

  function init(id, optionsJson) {
    const options = optionsJson ? JSON.parse(optionsJson) : {};
    pendingInits[id] = options;
    tryInit(id);
  }

  // Flutter attaches the platform-view element after the first frame, which can
  // be later than the Dart-side init call. Wait for the container instead of
  // silently giving up.
  function tryInit(id) {
    const options = pendingInits[id];
    if (!options) return;
    const container = document.getElementById(id);
    if (!container) {
      window.setTimeout(function () {
        tryInit(id);
      }, 40);
      return;
    }
    delete pendingInits[id];
    createMap(id, container, options);
  }

  function createMap(id, container, options) {
    if (maps[id]) {
      maps[id].map.remove();
      delete maps[id];
    }
    const maplibregl = window.maplibregl;
    if (!maplibregl) {
      container.innerHTML =
        '<div class="nw-map-error">Map library failed to load. Route data is still available in the list.</div>';
      return;
    }

    const map = new maplibregl.Map({
      container: container,
      style: style,
      center: [options.lng ?? 77.604, options.lat ?? 12.9756],
      zoom: options.zoom ?? 13.6,
      minZoom: 10.5,
      maxZoom: 18.5,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      pitch: 0,
      bearing: 0,
      fadeDuration: 120,
      maxBounds: [
        [77.20, 12.62],
        [78.0, 13.32],
      ],
    });

    map.addControl(
      new maplibregl.AttributionControl({ compact: true, customAttribution: 'NightWise' }),
      'bottom-right'
    );

    map.on('load', function () {
      map.addSource('nw-routes-base', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addSource('nw-routes-selected', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });

      map.addLayer({
        id: 'nw-route-casing',
        type: 'line',
        source: 'nw-routes-base',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#000000',
          'line-width': 7,
          'line-opacity': 0.75,
        },
      });
      map.addLayer({
        id: 'nw-route-line',
        type: 'line',
        source: 'nw-routes-base',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], palette.muted],
          'line-width': 4,
          'line-opacity': 0.85,
        },
      });
      map.addLayer({
        id: 'nw-route-casing-selected',
        type: 'line',
        source: 'nw-routes-selected',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 11,
          'line-opacity': 0.92,
        },
      });
      map.addLayer({
        id: 'nw-route-line-selected',
        type: 'line',
        source: 'nw-routes-selected',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'color'], palette.accent],
          'line-width': 7,
          'line-opacity': 1,
        },
      });

      const record = maps[id];
      if (record) record.loaded = true;
      if (record && record.pending) {
        const pending = record.pending;
        record.pending = null;
        update(id, pending);
      }
    });

    map.on('click', function (event) {
      if (typeof window.nightwiseOnMapTap === 'function') {
        window.nightwiseOnMapTap(event.lngLat.lng, event.lngLat.lat);
      }
    });

    map.on('dragstart', function () {
      if (typeof window.nightwiseOnMapPan === 'function') {
        window.nightwiseOnMapPan(id);
      }
    });

    const resize = new ResizeObserver(function () {
      map.resize();
    });
    resize.observe(container);

    maps[id] = {
      map: map,
      resize: resize,
      markers: {},
      container: container,
      pending: pendingStates[id] || options.state || null,
      loaded: false,
    };
    delete pendingStates[id];
  }

  function ensureMarkers(record, state) {
    const map = record.map;
    const maplibregl = window.maplibregl;
    const markers = record.markers;

    function setMarker(key, lngLat, kind) {
      if (!lngLat) {
        if (markers[key]) {
          markers[key].remove();
          delete markers[key];
        }
        return;
      }
      if (markers[key]) {
        markers[key].setLngLat([lngLat.lng, lngLat.lat]);
        return;
      }
      const marker = new maplibregl.Marker({
        element: markerElement(kind),
        anchor: kind === 'destination' ? 'bottom' : 'center',
      })
        .setLngLat([lngLat.lng, lngLat.lat])
        .addTo(map);
      markers[key] = marker;
    }

    setMarker('origin', state.origin, 'origin');
    setMarker('destination', state.destination, 'destination');
    setMarker('current', state.current, 'current');
    if (markers.current) {
      const element = markers.current.getElement();
      element.classList.toggle('nw-navigation-puck', !!state.navigation);
      markers.current.setRotationAlignment('map');
      markers.current.setRotation(state.navigation ? state.bearing : 0);
    }
  }

  function update(id, stateJson) {
    const state =
      typeof stateJson === 'string'
        ? JSON.parse(stateJson)
        : stateJson || {};
    const record = maps[id];
    if (!record) {
      const previous = pendingStates[id];
      if (previous && previous.fit) state.fit = true;
      pendingStates[id] = state;
      return;
    }
    if (!record.loaded) {
      if (record.pending && record.pending.fit) state.fit = true;
      record.pending = state;
      return;
    }
    const map = record.map;
    const selectedId = state.selectedRouteId;
    const routes = Array.isArray(state.routes) ? state.routes : [];
    const baseFeatures = [];
    const selectedFeatures = [];
    const bounds = new window.maplibregl.LngLatBounds();

    routes.forEach(function (route) {
      if (!route || !Array.isArray(route.coordinates) || route.coordinates.length < 2) return;
      const feature = {
        type: 'Feature',
        properties: {
          id: route.id,
          label: route.label || '',
          color: route.color || palette.muted,
        },
        geometry: { type: 'LineString', coordinates: route.coordinates },
      };
      if ((selectedId && route.id === selectedId) || (!selectedId && routes.length === 1)) {
        const segs = Array.isArray(route.segments) ? route.segments : [];
        if (segs.length > 0) {
          segs.forEach(function (seg) {
            if (!seg || !Array.isArray(seg.coordinates) || seg.coordinates.length < 2) return;
            selectedFeatures.push({
              type: 'Feature',
              properties: { id: route.id, label: route.label || '', color: seg.color || route.color || palette.accent },
              geometry: { type: 'LineString', coordinates: seg.coordinates },
            });
          });
        } else {
          selectedFeatures.push(feature);
        }
      } else {
        baseFeatures.push(feature);
      }
      route.coordinates.forEach(function (coord) {
        bounds.extend(coord);
      });
    });

    const base = map.getSource('nw-routes-base');
    const selected = map.getSource('nw-routes-selected');
    if (base) base.setData({ type: 'FeatureCollection', features: baseFeatures });
    if (selected) selected.setData({ type: 'FeatureCollection', features: selectedFeatures });

    const lightData = {type:'FeatureCollection', features:(state.lightPoints || []).map(p => ({
      type:'Feature', properties:{}, geometry:{type:'Point',coordinates:[p.lng,p.lat]}
    }))};
    if (!map.getSource('nw-light-points') && lightData.features.length) {
      map.addSource('nw-light-points',{type:'geojson',data:lightData});
      map.addLayer({id:'nw-light-layer',type:'circle',source:'nw-light-points',
        paint:{'circle-radius':5,'circle-color':'#ffffff','circle-stroke-color':'#111111','circle-stroke-width':2}});
    } else if (map.getSource('nw-light-points')) map.getSource('nw-light-points').setData(lightData);
    ensureMarkers(record, state);

    if (state.follow && state.current) {
      map.easeTo({
        center: [state.current.lng, state.current.lat],
        zoom: Math.max(map.getZoom(), 16),
        bearing: state.navigation ? state.bearing : 0,
        pitch: state.navigation ? 40 : 0,
        padding: state.navigationPadding || 0,
        duration: 500,
      });
      return;
    }

    if (state.fit && !bounds.isEmpty()) {
      const w = record.container ? record.container.clientWidth : 800;
      const h = record.container ? record.container.clientHeight : 800;
      const isMobile = w < 720;
      const defaultPadding = isMobile
        ? { top: 88, right: 44, bottom: Math.round(h * 0.50), left: 44 }
        : { top: 96, right: Math.min(480, Math.round(w * 0.42)), bottom: 96, left: 80 };
      map.fitBounds(bounds, {
        padding: state.fitPadding || defaultPadding,
        duration: 650,
        maxZoom: 16.2,
      });
      return;
    }

    if (state.origin && state.destination && routes.length === 0 && state.fit) {
      const odBounds = new window.maplibregl.LngLatBounds()
        .extend([state.origin.lng, state.origin.lat])
        .extend([state.destination.lng, state.destination.lat]);
      map.fitBounds(odBounds, {
        padding: state.fitPadding || { top: 110, right: 110, bottom: 260, left: 110 },
        duration: 500,
        maxZoom: 15.5,
      });
      return;
    }

    if (state.fit && state.center && routes.length === 0) {
      const current = map.getCenter();
      const moved = Math.abs(current.lat - state.center.lat) > 0.00005 ||
        Math.abs(current.lng - state.center.lng) > 0.00005;
      if (moved || (state.zoom && Math.abs(map.getZoom() - state.zoom) > 0.05)) {
        map.easeTo({
          center: [state.center.lng, state.center.lat],
          zoom: state.zoom || map.getZoom(),
          duration: 450,
        });
      }
    }
  }

  function zoomBy(id, delta) {
    const record = maps[id];
    if (!record) return;
    record.map.easeTo({ zoom: record.map.getZoom() + delta, duration: 240 });
  }

  function recenter(id, lng, lat) {
    const record = maps[id];
    if (!record) return;
    record.map.easeTo({ center: [lng, lat], zoom: 15.2, duration: 500 });
  }

  function destroy(id) {
    delete pendingInits[id];
    delete pendingStates[id];
    const record = maps[id];
    if (!record) return;
    try {
      record.resize.disconnect();
      record.map.remove();
    } catch (error) {
      // The container may already be gone during a hot restart.
      console.warn('NightWise map cleanup failed', error);
    }
    delete maps[id];
  }

  window.NightWiseMap = {
    init: init,
    update: update,
    zoomBy: zoomBy,
    recenter: recenter,
    destroy: destroy,
    debug: function (id) {
      const record = maps[id];
      if (!record) return { exists: false, pending: pendingStates[id] || null };
      const base = record.map.getSource('nw-routes-base');
      const selected = record.map.getSource('nw-routes-selected');
      return {
        exists: true,
        loaded: record.loaded,
        pending: record.pending,
        markers: Object.keys(record.markers),
        base: base ? base._data : null,
        selected: selected ? selected._data : null,
        center: record.map.getCenter(),
        zoom: record.map.getZoom(),
      };
    },
  };
})();
