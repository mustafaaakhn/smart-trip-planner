"use strict";

(() => {
  const routeColor = "#b83a16";
  const markerName = place => `Show details for ${place.name}`;
  const point = ({ lat, lon }) => ({ lat, lng: lon });

  // Use Leaflet with OpenStreetMap when Google Maps is unavailable.
  function createLeafletMap(canvas, events, showTileError) {
    if (!globalThis.L) throw new Error("Leaflet unavailable");
    const map = L.map(canvas, { scrollWheelZoom: true, fadeAnimation: false });
    map.attributionControl.setPrefix('<a href="/vendor/leaflet-license.txt" target="_blank" rel="noopener" title="Leaflet licence">Leaflet</a>');
    const drawing = L.layerGroup().addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
      maxZoom: 19,
    }).on("tileerror", () => showTileError(true)).on("tileload", () => showTileError(false)).addTo(map);
    map.on("click", events.onDismiss);
    new ResizeObserver(() => {
      if (canvas.clientWidth) map.invalidateSize({ animate: false, pan: false });
    }).observe(canvas);

    function fit(city, points) {
      map.invalidateSize({ animate: false, pan: false });
      const bounds = points.map(({ place }) => point(place));
      if (bounds.length > 1) map.fitBounds(bounds, {
        maxZoom: 16, paddingTopLeft: [36, 75], paddingBottomRight: [36, 36], animate: false,
      });
      else map.setView(bounds[0] ?? point(city), bounds.length ? 16 : 12, { animate: false });
    }

    return {
      fit,
      redraw(city, points, route, fitCamera) {
        drawing.clearLayers();
        if (fitCamera) fit(city, points);
        if (route.length > 1) L.polyline(route.map(point), {
          className: "trip-route-line", color: routeColor, weight: 4, opacity: .87, interactive: false,
        }).addTo(drawing);

        return points.map(({ place, label }) => {
          const text = document.createElement("span");
          text.textContent = place.name;
          const markerIcon = L.divIcon({
            className: "trip-map-marker", html: label, iconSize: [28, 28], iconAnchor: [14, 14],
          });
          const marker = L.marker(point(place), { icon: markerIcon, autoPanOnFocus: false })
            .bindTooltip(text, { direction: "top", offset: [0, -16], opacity: 1 })
            .on("click", () => events.onSelect(place))
            .on("mouseover", () => events.onHover(place, true))
            .on("mouseout", () => events.onHover(place, false))
            .addTo(drawing);
          const node = marker.getElement();
          node.setAttribute("aria-label", markerName(place));
          node.addEventListener("keydown", event => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            events.onSelect(place);
          });
          return {
            place, node,
            highlight(active, options) {
              marker.setZIndexOffset(active ? 1000 : 0);
              if (active && options.reveal) map.panInside(marker.getLatLng(), {
                paddingTopLeft: [42, 58], paddingBottomRight: [42, options.bottomPadding], animate: false,
              });
              if (active && options.label) marker.openTooltip();
              else marker.closeTooltip();
            },
          };
        });
      },
    };
  }

  // Load the Google Maps libraries together and fall back after errors or a timeout.
  function loadGoogleMaps(config, onAuthFailure) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const callback = "initialiseSmartTripGoogleMaps";
      function finish(error, libraries) {
        clearTimeout(timeout);
        delete globalThis[callback];
        if (error) {
          script.remove();
          reject(error);
        } else resolve(libraries);
      }

      const timeout = setTimeout(() => finish(new Error("Google Maps timed out")), 8000);
      globalThis.gm_authFailure = () => {
        // The Maps API can report authentication errors after its libraries load.
        onAuthFailure();
        finish(new Error("Google Maps authentication failed"));
      };
      globalThis[callback] = async () => {
        try {
          const [maps, markers, core] = await Promise.all(["maps", "marker", "core"].map(library =>
            globalThis.google.maps.importLibrary(library)));
          finish(null, { ...maps, ...markers, ...core });
        } catch (error) {
          finish(error);
        }
      };

      const url = new URL("https://maps.googleapis.com/maps/api/js");
      url.search = new URLSearchParams({
        key: config.key, loading: "async", callback, v: "weekly", language: "en", auth_referrer_policy: "origin",
      });
      script.src = url;
      script.async = true;
      script.nonce = document.querySelector("script[nonce]")?.nonce ?? "";
      script.onerror = () => finish(new Error("Google Maps script unavailable"));
      document.head.append(script);
    });
  }

  // Give Google Maps the same drawing and click controls as the Leaflet map.
  function createGoogleMap(canvas, { Map: GoogleMap, Polyline, AdvancedMarkerElement, LatLngBounds }, mapId, city, events) {
    const map = new GoogleMap(canvas, {
      center: point(city), zoom: 12, mapId, clickableIcons: true, streetViewControl: false,
      fullscreenControl: false, zoomControl: true,
      gestureHandling: matchMedia("(any-pointer: fine)").matches ? "greedy" : "cooperative",
    });
    let markers = [];
    let routeLine;
    let fitListener;
    map.addListener("click", event => {
      if (!event.placeId) {
        events.onDismiss();
        return;
      }
      event.stop();
      events.onPoiSelect(event.placeId);
    });

    function fit(city, points) {
      fitListener?.remove();
      fitListener = null;
      if (points.length > 1) {
        const bounds = new LatLngBounds();
        for (const { place } of points) bounds.extend(point(place));
        fitListener = map.addListener("idle", () => {
          fitListener?.remove();
          fitListener = null;
          if (map.getZoom() > 16) map.setZoom(16);
        });
        map.fitBounds(bounds, { top: 75, right: 36, bottom: 36, left: 36 });
      } else {
        map.setCenter(point(points[0]?.place ?? city));
        map.setZoom(points.length ? 16 : 12);
      }
    }

    return {
      fit,
      redraw(city, points, route, fitCamera) {
        for (const marker of markers) marker.map = null;
        markers = [];
        routeLine?.setMap(null);
        routeLine = null;
        if (fitCamera) fit(city, points);
        if (route.length > 1) {
          routeLine = new Polyline({
            map, path: route.map(point), strokeColor: routeColor, strokeOpacity: .87, strokeWeight: 4, clickable: false,
          });
        }
        return points.map(({ place, label }) => {
          const node = document.createElement("span");
          node.className = "trip-map-marker google-trip-marker";
          node.textContent = label;
          const marker = new AdvancedMarkerElement({
            map, position: point(place), title: markerName(place),
            gmpClickable: true, anchorTop: "-50%",
          });
          marker.append(node);
          marker.addEventListener("gmp-click", () => events.onSelect(place));
          marker.addEventListener("pointerenter", event => {
            if (event.pointerType === "mouse") events.onHover(place, true);
          });
          marker.addEventListener("pointerleave", event => {
            if (event.pointerType === "mouse") events.onHover(place, false);
          });
          markers.push(marker);
          return {
            place, node,
            highlight(active, options) {
              marker.zIndex = active ? 1000 : 1;
              if (active && options.reveal) {
                const position = point(place);
                map.panToBounds(new LatLngBounds(position, position), {
                  top: 45, right: 42, bottom: options.bottomPadding, left: 42,
                });
              }
            },
          };
        });
      },
    };
  }

  globalThis.createTripMap = function createTripMap(container, feedback, events) {
    let started = false;
    let map;
    let model;
    let displayed;
    let markers = [];
    let activeId;
    let activeOptions;
    let warning = "";
    let startup;

    function report(message = warning) {
      feedback.textContent = message;
      feedback.hidden = !message;
    }

    function canvasFor(provider) {
      const canvas = document.createElement("div");
      canvas.className = "trip-map-canvas";
      canvas.dataset.mapProvider = provider;
      container.replaceChildren(canvas);
      displayed = null;
      markers = [];
      return canvas;
    }

    function startLeaflet(message = "") {
      if (container.firstElementChild?.dataset.mapProvider === "openstreetmap") return;
      warning = message;
      report();
      try {
        map = createLeafletMap(canvasFor("openstreetmap"), events, failed =>
          report(failed ? "The map background is currently unavailable." : undefined));
        draw();
      } catch {
        report("The map could not load. Reload the page to try again.");
      }
    }

    async function start() {
      // The server provides Google Maps settings when a browser key is configured.
      let google;
      try {
        const response = await fetch("/api/map-config", { signal: AbortSignal.timeout(4000) });
        if (response.ok) ({ google } = await response.json());
      } catch {
        startLeaflet();
        return;
      }
      if (!google?.key) {
        startLeaflet();
        return;
      }

      const useFallback = () => startLeaflet("Google Maps is unavailable. Showing OpenStreetMap.");
      report("Loading Google Maps…");
      try {
        const libraries = await loadGoogleMaps(google, useFallback);
        const canvas = canvasFor("google");
        const googleMap = createGoogleMap(canvas, libraries, google.mapId, model.city, events);
        if (canvas.isConnected) {
          map = googleMap;
          report();
          draw();
        }
      } catch {
        useFallback();
      }
    }

    function draw() {
      if (!map || !model || !container.clientWidth) return;
      const { city, points, picked, route, key, keepCamera } = model;
      // Redraw only when the city, markers or route change.
      if (key !== displayed) {
        markers = map.redraw(city, points, route, !keepCamera || !displayed);
        displayed = key;
      }
      for (const { place, node } of markers) node.classList.toggle("is-picked", picked.has(place.id));
      renderHighlight();
    }

    function renderHighlight() {
      if (!activeOptions) return;
      for (const marker of markers) {
        const active = marker.place.id === activeId;
        marker.node.classList.toggle("is-active", active);
        marker.highlight(active, activeOptions);
      }
    }

    return {
      // Include the city in the drawing key so switching destinations refits the map.
      show(city, points, picked, route, keepCamera = false) {
        const key = JSON.stringify([city.lat, city.lon,
          points.map(({ place, label }) => [place.id, place.lat, place.lon, label]), route.map(place => place.id)]);
        model = { city, points, picked, route, key, keepCamera };
        if (!started) {
          started = true;
          startup = start();
        }
        draw();
      },

      setActive(id, options) {
        activeId = id;
        activeOptions = options;
        renderHighlight();
      },

      async lookupGooglePlace(id) {
        await startup;
        if (container.firstElementChild?.dataset.mapProvider !== "google") throw new Error("Google Maps is unavailable");
        const { Place } = await google.maps.importLibrary("places");
        const { place } = await new Place({ id, requestedLanguage: "en" }).fetchFields({
          fields: ["displayName", "formattedAddress", "location", "primaryTypeDisplayName"],
        });
        if (!place.displayName || !place.location) throw new Error("Place details are unavailable");
        return {
          id: `google:${id}`, googlePlaceId: id, name: place.displayName, address: place.formattedAddress || "",
          lat: place.location.lat(), lon: place.location.lng(), matches: [], category: place.primaryTypeDisplayName || "",
        };
      },

      fitView() {
        if (map && model && container.clientWidth) map.fit(model.city, model.points);
      },
    };
  };
})();
