/**
 * Build a request-based expression for a legacy `$weather` / `ctx.weather`
 * call. The deprecated host function is no longer exposed on ctx, but old
 * migrated scripts still need its metric semantics.
 */
export function weatherPromiseExpression(cityCode: string, metricCode: string) {
  return `(async () => {
    const __weatherCityArg = ${cityCode};
    const __weatherMetricArg = ${metricCode};
    let __weatherCity = typeof __weatherCityArg === "string" ? __weatherCityArg.trim() : "";
    if (__weatherCity === "auto") __weatherCity = await ctx.util.ipToLocation();
    if (__weatherCity === "") throw ctx.util.error("missing-city", "a city is required");
    const __weatherData = await ctx.request({ method: "GET", url: "https://wttr.in/" + encodeURIComponent(__weatherCity) + "?format=j1", acceptTextJson: true });
    const __weatherCurrent = Array.isArray(__weatherData?.current_condition) ? __weatherData.current_condition[0] : undefined;
    const __weatherDays = Array.isArray(__weatherData?.weather) ? __weatherData.weather : [];
    const __weatherText = (value) => typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
    const __weatherRange = (day) => {
      const low = __weatherText(day?.mintempC);
      const high = __weatherText(day?.maxtempC);
      return low === undefined || high === undefined ? undefined : low + "–" + high + "°C";
    };
    const __weatherMetric = typeof __weatherMetricArg === "string" && __weatherMetricArg !== "" ? __weatherMetricArg : "current-temp";
    let __weatherValue;
    if (__weatherMetric === "current-temp") {
      const value = __weatherText(__weatherCurrent?.temp_C);
      if (value !== undefined) __weatherValue = value + "°C";
    } else if (__weatherMetric === "feels-like") {
      const value = __weatherText(__weatherCurrent?.FeelsLikeC);
      if (value !== undefined) __weatherValue = value + "°C";
    } else if (__weatherMetric === "humidity") {
      const value = __weatherText(__weatherCurrent?.humidity);
      if (value !== undefined) __weatherValue = value + "%";
    } else if (__weatherMetric === "wind") {
      const speed = __weatherText(__weatherCurrent?.windspeedKmph);
      const direction = __weatherText(__weatherCurrent?.winddir16Point);
      if (speed !== undefined) __weatherValue = direction === undefined ? speed + " km/h" : speed + " km/h " + direction;
    } else if (__weatherMetric === "condition") {
      const description = __weatherCurrent?.weatherDesc;
      const value = Array.isArray(description) ? __weatherText(description[0]?.value) : undefined;
      if (value !== undefined) __weatherValue = value;
    } else if (__weatherMetric === "today-range") {
      const value = __weatherRange(__weatherDays[0]);
      if (value !== undefined) __weatherValue = value;
    } else if (__weatherMetric === "tomorrow-range") {
      const value = __weatherRange(__weatherDays[1]);
      if (value !== undefined) __weatherValue = value;
    }
    if (__weatherValue === undefined) throw ctx.util.error("invalid-weather-response", "no value for " + __weatherMetric);
    return __weatherValue;
  })()`
}
