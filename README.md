# Smart Trip Planner

Smart Trip Planner is a university group project for the Adaptive Data Processing Systems course. It helps travellers find places to visit and organise them into a daily itinerary.

The course requires students to be the authors of the development work and submission materials. Mustafa is responsible for development with the instructor's approval. Team members and their presentation roles can be introduced during the live presentation.

## What it does

- Add one or more cities with separate dates and one shared budget.
- Explore each city's attractions by name or interest, or generate an itinerary using the forecast, budget and distance between stops.
- Move stops between days, reorder them and view them on a map. Open walking directions in Google Maps.
- Track spending, take notes and reopen trips from the same browser and site address.

Leave a gap between cities for travel if you need one. Activities stay within each city's dates, and the budget covers the whole trip.

The app uses HTML, CSS and JavaScript in the browser, a Node.js server for the API, and `localStorage` for saved trips. The server serves both the app and its API.

## External services

- **Geoapify** provides city suggestions and place searches. **OpenWeather** provides the forecast and is a fallback for city search.
- **Check The View** supplies the ranked attraction catalog used for recommendations.
- **Google Maps JavaScript API** displays the optional Google map. **Places API (New)** provides details for Google's own pins. The fallback uses Leaflet with OpenStreetMap tiles.
- **Wikimedia Commons**, **Wikidata** and **Wikipedia** help find place photos. **Openverse** searches Flickr for fallback photos. Photo credits link to the original source.

## Run locally

1. Use Node.js 22.9 or later, below 25, and run `npm ci`.
2. Create a local `.env` file from `.env.example`. Fill in `OPENWEATHER_API_KEY` and `GEOAPIFY_API_KEY` for live weather and search.
3. Run `npm start` and open [the local app](http://127.0.0.1:3000/).

For Google Maps, set `GOOGLE_MAPS_BROWSER_KEY` and restrict it to the app's website and the Google Maps APIs it uses. You can also set `GOOGLE_MAPS_MAP_ID` to replace the default demo map ID. OpenWeather and Geoapify keys stay on the server. Keep `.env` out of Git. [Google Maps key setup](https://developers.google.com/maps/documentation/javascript/get-api-key)

## Run the tests

Run `node --test` from the project folder. The tests cover city and place search, catalog recommendations and itinerary scheduling. They use sample provider responses and run without API keys.

## Deployment

`render.yaml` defines a Render Web Service that installs dependencies with `npm ci`, starts with `npm start` and checks `/healthz`. To deploy, connect the repository as a Render Blueprint and set the API keys in the service's environment settings. [Render Blueprint reference](https://render.com/docs/blueprint-spec)
