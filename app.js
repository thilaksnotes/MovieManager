
/**
 * Movie & Series Tracker
 * Steps 4–5: Read-only data layer and dashboard calculations.
 *
 * Does not modify spreadsheet data.
 * Does not deploy an API.
 */

const TRACKER_CONFIG = {
  sheetName: "Watched Data",
  titleHeader: "Movie/Series Name",
  typeHeader: "Movie or Series?",
  requiredHeaders: [
    "Timestamp",
    "Movie/Series Name",
    "Movie or Series?",
    "Language",
    "Start Date",
    "End Date",
    "Rating",
    "Watch Time",
    "Genre",
    "Observations"
  ]
};

/**
 * Resolve a valid timezone string.
 * Spreadsheet timezone is preferred, followed by script timezone.
 */
function getTrackerTimeZone_(spreadsheet) {
  let timezone = "";

  try {
    if (spreadsheet) {
      timezone = spreadsheet.getSpreadsheetTimeZone();
    }
  } catch (error) {
    console.warn("Could not read spreadsheet timezone.");
  }

  if (typeof timezone !== "string" || !timezone.trim()) {
    timezone = "";
  }

  if (!timezone) {
    try {
      timezone = Session.getScriptTimeZone();
    } catch (error) {
      console.warn("Could not read script timezone.");
    }
  }

  if (typeof timezone !== "string" || !timezone.trim()) {
    timezone = "Asia/Kolkata";
  }

  // Validate the timezone before passing it to formatDate().
  try {
    Utilities.formatDate(new Date(), timezone, "yyyy-MM-dd");
  } catch (error) {
    timezone = "Asia/Kolkata";
  }

  return timezone;
}

/**
 * Read and validate the spreadsheet structure.
 */
function getWatchedDataContext_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();

  if (!spreadsheet) {
    throw new Error(
      "No active spreadsheet found. Open Apps Script from the Google Sheet."
    );
  }

  const sheet = spreadsheet.getSheetByName(
    TRACKER_CONFIG.sheetName
  );

  if (!sheet) {
    throw new Error(
      'Sheet "' + TRACKER_CONFIG.sheetName + '" not found.'
    );
  }

  const values = sheet.getDataRange().getValues();

  if (values.length === 0) {
    throw new Error("The watched data sheet is empty.");
  }

  const headers = values[0].map(value =>
    String(value).trim()
  );

  const missing = TRACKER_CONFIG.requiredHeaders.filter(
    header => !headers.includes(header)
  );

  if (missing.length > 0) {
    throw new Error(
      "Missing required headers: " + missing.join(", ")
    );
  }

  const columnIndex = {};

  headers.forEach((header, index) => {
    columnIndex[header] = index;
  });

  return {
    spreadsheet: spreadsheet,
    sheet: sheet,
    values: values,
    headers: headers,
    columnIndex: columnIndex
  };
}

/**
 * Convert a spreadsheet cell to a JSON-safe value.
 */
function serializeCell_(value, header, timezone) {
  if (value === "" || value === null || value === undefined) {
    return "";
  }

  if (value instanceof Date && !isNaN(value.getTime())) {
    if (header === "Timestamp") {
      return Utilities.formatDate(
        value,
        timezone,
        "yyyy-MM-dd'T'HH:mm:ss"
      );
    }

    return Utilities.formatDate(
      value,
      timezone,
      "yyyy-MM-dd"
    );
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  return String(value).trim();
}

/**
 * Return valid viewing records.
 * Blank rows and summary rows are ignored.
 */
function readWatchedEntries() {
  const context = getWatchedDataContext_();
  const index = context.columnIndex;
  const timezone = getTrackerTimeZone_(context.spreadsheet);

  const titleIndex = index[TRACKER_CONFIG.titleHeader];
  const typeIndex = index[TRACKER_CONFIG.typeHeader];

  const entries = [];

  for (let i = 1; i < context.values.length; i++) {
    const row = context.values[i];

    const title = String(row[titleIndex] ?? "").trim();
    const type = String(row[typeIndex] ?? "")
      .trim()
      .toLowerCase();

    if (!title || !["movie", "series"].includes(type)) {
      continue;
    }

    const entry = {};

    TRACKER_CONFIG.requiredHeaders.forEach(header => {
      entry[header] = serializeCell_(
        row[index[header]],
        header,
        timezone
      );
    });

    entry[TRACKER_CONFIG.titleHeader] = title;
    entries.push(entry);
  }

  return entries;
}

/**
 * Verify the read-only data layer.
 */
function testReadWatchedEntries() {
  const entries = readWatchedEntries();

  const movieCount = entries.filter(entry =>
    String(entry[TRACKER_CONFIG.typeHeader])
      .trim()
      .toLowerCase() === "movie"
  ).length;

  const result = {
    testPassed: true,
    totalEntries: entries.length,
    movieEntries: movieCount,
    seriesEntries: entries.length - movieCount,
    firstEntry: entries.length > 0 ? {
      title: entries[0][TRACKER_CONFIG.titleHeader],
      type: entries[0][TRACKER_CONFIG.typeHeader],
      startDate: entries[0]["Start Date"],
      watchTime: entries[0]["Watch Time"]
    } : null
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * Convert a spreadsheet date into a calendar date.
 * Date-only strings are parsed without timezone shifting.
 */
function toCalendarDate_(value, timezone) {
  if (value === "" || value === null || value === undefined) {
    return null;
  }

  let dateText = "";

  if (value instanceof Date) {
    if (isNaN(value.getTime())) {
      return null;
    }

    dateText = Utilities.formatDate(
      value,
      timezone,
      "yyyy-MM-dd"
    );
  } else {
    const text = String(value).trim();

    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);

    if (match) {
      dateText = text;
    } else {
      const parsed = new Date(text);

      if (isNaN(parsed.getTime())) {
        return null;
      }

      dateText = Utilities.formatDate(
        parsed,
        timezone,
        "yyyy-MM-dd"
      );
    }
  }

  const parts = dateText.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (!parts) {
    return null;
  }

  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);

  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return {
    year: year,
    month: month,
    day: day,
    key: dateText,
    utc: utc
  };
}

/**
 * Return a YYYY-MM key.
 */
function monthKey_(date) {
  return date.year + "-" +
    String(date.month).padStart(2, "0");
}

/**
 * Calculate dashboard metrics.
 * Read-only: no spreadsheet changes.
 *
 * Cross-month rule:
 * Distribute whole minutes evenly over inclusive calendar days.
 * Remaining minutes are allocated to the earliest days.
 * This is an estimate, not actual daily viewing information.
 */
function calculateDashboardData() {
  const context = getWatchedDataContext_();

  // IMPORTANT: always use the validated timezone helper.
  const timezone = getTrackerTimeZone_(context.spreadsheet);

  const index = context.columnIndex;
  const values = context.values;

  const titleIndex = index["Movie/Series Name"];
  const typeIndex = index["Movie or Series?"];
  const startIndex = index["Start Date"];
  const endIndex = index["End Date"];
  const timeIndex = index["Watch Time"];
  const ratingIndex = index["Rating"];

  const todayKey = Utilities.formatDate(
    new Date(),
    timezone,
    "yyyy-MM"
  );

  const currentParts = todayKey.split("-").map(Number);
  const currentYear = currentParts[0];
  const currentMonth = currentParts[1];

  const monthlyTotals = {};
  const monthlyEntries = {};

  // Create the current month and preceding 11 months.
  for (let offset = 11; offset >= 0; offset--) {
    const monthDate = new Date(
      Date.UTC(currentYear, currentMonth - 1 - offset, 1)
    );

    const key = monthDate.getUTCFullYear() + "-" +
      String(monthDate.getUTCMonth() + 1).padStart(2, "0");

    monthlyTotals[key] = 0;
    monthlyEntries[key] = 0;
  }

  let movieCount = 0;
  let seriesCount = 0;
  let ratingSum = 0;
  let ratingCount = 0;
  let totalWatchMinutes = 0;
  let invalidDateEntries = 0;
  let invalidDurationEntries = 0;

  for (let i = 1; i < values.length; i++) {
    const row = values[i];

    const title = String(row[titleIndex] ?? "").trim();
    const type = String(row[typeIndex] ?? "")
      .trim()
      .toLowerCase();

    // Exclude blank rows and summary rows.
    if (!title || !["movie", "series"].includes(type)) {
      continue;
    }

    const statusIndex = index["Status"];
    const rowStatus = statusIndex === undefined ? "COMPLETED" :
      String(row[statusIndex] || "COMPLETED").trim().toUpperCase();
    if (rowStatus === "IN_PROGRESS") continue;

    if (type === "movie") {
      movieCount++;
    } else {
      seriesCount++;
    }

    const ratingValue = row[ratingIndex];

    if (
      ratingValue !== "" &&
      ratingValue !== null &&
      ratingValue !== undefined &&
      Number.isFinite(Number(ratingValue))
    ) {
      ratingSum += Number(ratingValue);
      ratingCount++;
    }

    const start = toCalendarDate_(row[startIndex], timezone);

    if (!start) {
      invalidDateEntries++;
      continue;
    }

    let end = toCalendarDate_(row[endIndex], timezone);

    if (!end) {
      const endValue = row[endIndex];

      if (
        endValue !== "" &&
        endValue !== null &&
        endValue !== undefined
      ) {
        invalidDateEntries++;
        continue;
      }

      end = start;
    }

    if (end.utc < start.utc) {
      invalidDateEntries++;
      continue;
    }

    const rawMinutes = row[timeIndex];

    if (
      rawMinutes === "" ||
      rawMinutes === null ||
      rawMinutes === undefined ||
      typeof rawMinutes === "boolean"
    ) {
      invalidDurationEntries++;
      continue;
    }

    const minutes = Number(rawMinutes);

    if (!Number.isFinite(minutes) || minutes < 0 ||
        !Number.isInteger(minutes)) {
      invalidDurationEntries++;
      continue;
    }

    totalWatchMinutes += minutes;

    const numberOfDays =
      Math.round((end.utc - start.utc) / 86400000) + 1;

    const baseMinutes = Math.floor(minutes / numberOfDays);
    const remainder = minutes % numberOfDays;

    for (let dayIndex = 0; dayIndex < numberOfDays; dayIndex++) {
      const dayDate = new Date(
        start.utc + dayIndex * 86400000
      );

      const key = dayDate.getUTCFullYear() + "-" +
        String(dayDate.getUTCMonth() + 1).padStart(2, "0");

      const allocatedMinutes =
        baseMinutes + (dayIndex < remainder ? 1 : 0);

      if (
        Object.prototype.hasOwnProperty.call(monthlyTotals, key)
      ) {
        monthlyTotals[key] += allocatedMinutes;
        monthlyEntries[key]++;
      }
    }
  }

  const previousDate = new Date(
    Date.UTC(currentYear, currentMonth - 2, 1)
  );

  const previousKey = previousDate.getUTCFullYear() + "-" +
    String(previousDate.getUTCMonth() + 1).padStart(2, "0");

  const currentMinutes = monthlyTotals[todayKey] || 0;
  const previousMinutes = monthlyTotals[previousKey] || 0;

  let changePercent = null;

  if (previousMinutes > 0) {
    changePercent = Math.round(
      ((currentMinutes - previousMinutes) / previousMinutes) * 10000
    ) / 100;
  }

  const trend = Object.keys(monthlyTotals).map(key => ({
    month: key,
    watchMinutes: monthlyTotals[key],
    allocatedCalendarDays: monthlyEntries[key]
  }));

  const result = {
    generatedAt: Utilities.formatDate(
      new Date(),
      timezone,
      "yyyy-MM-dd'T'HH:mm:ss"
    ),

    timezone: timezone,

    summary: {
      totalViewingEntries: movieCount + seriesCount,
      movieEntries: movieCount,
      seriesEntries: seriesCount,
      totalWatchMinutes: totalWatchMinutes,
      averageRating: ratingCount > 0
        ? Math.round((ratingSum / ratingCount) * 100) / 100
        : null,
      ratedEntries: ratingCount
    },

    currentMonth: {
      month: todayKey,
      watchMinutes: currentMinutes,
      previousMonthMinutes: previousMinutes,
      changePercent: changePercent
    },

    monthlyTrend: trend,

    dataQuality: {
      entriesWithInvalidDates: invalidDateEntries,
      entriesWithInvalidDurations: invalidDurationEntries
    }
  };

  return result;
}

/**
 * Test dashboard calculations without writing to the sheet.
 */
function testDashboardCalculations() {
  const result = calculateDashboardData();

  console.log(JSON.stringify(result, null, 2));
  return result;
}


/**
 * Step 6A: Recent watch history.
 * Sort by End Date descending, then Timestamp descending.
 * Read-only: does not modify the spreadsheet.
 */
function getRecentWatchHistory(limit) {
  const entries = readWatchedEntries().filter(entry => entry["Status"] !== "IN_PROGRESS");

  const maxItems = Math.max(
    1,
    Math.min(Number(limit) || 20, 200)
  );

  function dateValue(value) {
    if (!value) return null;

    const date = new Date(value);
    return isNaN(date.getTime()) ? null : date.getTime();
  }

  entries.sort((a, b) => {
    const endA = dateValue(a["End Date"]);
    const endB = dateValue(b["End Date"]);

    // Entries with valid End Dates come first.
    if (endA === null && endB !== null) return 1;
    if (endA !== null && endB === null) return -1;

    if (endA !== null && endB !== null && endA !== endB) {
      return endB - endA;
    }

    const timestampA = dateValue(a["Timestamp"]);
    const timestampB = dateValue(b["Timestamp"]);

    if (timestampA === null && timestampB !== null) return 1;
    if (timestampA !== null && timestampB === null) return -1;

    if (
      timestampA !== null &&
      timestampB !== null &&
      timestampA !== timestampB
    ) {
      return timestampB - timestampA;
    }

    return 0;
  });

  return entries.slice(0, maxItems);
}

/**
 * Step 6B: Find titles matching an existing record.
 * Ignores capitalization and surrounding whitespace.
 * Read-only: does not modify the spreadsheet.
 */
function findDuplicateTitles(title) {
  const searchTitle = String(title || "")
    .trim()
    .toLocaleLowerCase();

  if (!searchTitle) {
    throw new Error("Enter a title to check for duplicates.");
  }

  const entries = readWatchedEntries();

  return entries.filter(entry =>
    String(entry["Movie/Series Name"] || "")
      .trim()
      .toLocaleLowerCase() === searchTitle
  );
}

/**
 * Test history sorting and duplicate lookup.
 */
function testRecentHistoryAndDuplicates() {
  const recent = getRecentWatchHistory(10);

  const duplicateMatches = findDuplicateTitles(
    recent.length > 0 ? recent[0]["Movie/Series Name"] : ""
  );

  const result = {
    recentEntryCount: recent.length,
    recentEntries: recent.map(entry => ({
      title: entry["Movie/Series Name"],
      type: entry["Movie or Series?"],
      endDate: entry["End Date"],
      timestamp: entry["Timestamp"]
    })),
    duplicateMatchCount: duplicateMatches.length,
    duplicateTitles: duplicateMatches.map(entry => ({
      title: entry["Movie/Series Name"],
      endDate: entry["End Date"]
    }))
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}


/**
 * Step 7: Internal API contract.
 *
 * This router is not yet exposed as a web endpoint.
 * It can be tested from the Apps Script editor.
 */

function routeTrackerRequest_(request) {
  try {
    if (!request || typeof request !== "object") {
      throw new Error("A request object is required.");
    }

    // Accept common spellings from older/newer frontend builds.
    // Examples: inProgress, IN_PROGRESS, "IN progress", in-progress.
    const requestedAction = String(request.action || "").trim();
    const action = requestedAction.replace(/[\s_-]+/g, "").toLowerCase();

    let data;

    switch (action) {
      case "dashboard":
        data = calculateDashboardData();
        break;

      case "inprogress":
      case "getinprogress":
      case "currentlywatching":
        data = getInProgressEntries();
        break;

      case "recenthistory":
      case "getrecenthistory":
      case "history": {
        const limit = request.limit === undefined
          ? 20
          : Number(request.limit);

        if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
          throw new Error("limit must be an integer between 1 and 200.");
        }

        data = getRecentWatchHistory(limit);
        break;
      }

      case "checkduplicate":
      case "findduplicate": {
        const title = String(request.title || "").trim();

        if (!title) {
          throw new Error("title is required.");
        }

        data = findDuplicateTitles(title);
        break;
      }

      default:
        throw new Error("Unsupported action: " + requestedAction);
    }

    return {
      ok: true,
      action: requestedAction,
      data: data
    };

  } catch (error) {
    return {
      ok: false,
      error: error && error.message
        ? error.message
        : String(error)
    };
  }
}

/**
 * Test the internal API contract.
 * This function makes no spreadsheet changes.
 */
function testTrackerApiContract() {
  const dashboard = routeTrackerRequest_({
    action: "dashboard"
  });

  const history = routeTrackerRequest_({
    action: "recentHistory",
    limit: 5
  });

  const duplicate = routeTrackerRequest_({
    action: "checkDuplicate",
    title: "Paatal Lok S2"
  });

  const recentHistoryAlias = routeTrackerRequest_({ action: "recent-history", limit: 5 });
  const inProgressAlias = routeTrackerRequest_({ action: "IN progress" });
  const invalid = routeTrackerRequest_({
    action: "unknownAction"
  });

  const result = {
    dashboardPassed: dashboard.ok,
    historyPassed: history.ok &&
      Array.isArray(history.data) &&
      history.data.length <= 5,
    duplicateCheckPassed: duplicate.ok &&
      Array.isArray(duplicate.data),
    recentHistoryAliasPassed: recentHistoryAlias.ok && Array.isArray(recentHistoryAlias.data),
    inProgressAliasPassed: inProgressAlias.ok && Array.isArray(inProgressAlias.data),
    invalidActionRejected: !invalid.ok,

    dashboardSummary: dashboard.ok
      ? dashboard.data.summary
      : dashboard.error,

    recentHistoryCount: history.ok
      ? history.data.length
      : null,

    duplicateMatchCount: duplicate.ok
      ? duplicate.data.length
      : null,

    invalidActionError: invalid.error || null
  };

  console.log(JSON.stringify(result, null, 2));
  return result;
}


/**
 * Converts URL query parameters into a request for the existing router.
 * This helper can be tested without deploying the web app.
 */
function handleTrackerGetParameters_(params) {
  params = params || {};

  const request = {
    action: String(params.action || "").trim()
  };

  if (params.limit !== undefined) {
    request.limit = params.limit;
  }

  if (params.title !== undefined) {
    request.title = params.title;
  }

  return routeTrackerRequest_(request);
}

/**
 * Web app GET entry point.
 * This becomes externally accessible only after web-app deployment.
 */
function doGet(e) {
  const params = e && e.parameter ? e.parameter : {};
  const response = handleTrackerGetParameters_(params);

  return ContentService
    .createTextOutput(JSON.stringify(response))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Tests the GET handler internally without deploying the API.
 */
function testTrackerGetHandler() {
  const entries = readWatchedEntries();

  if (!entries.length) {
    throw new Error("No watched entries found to test against.");
  }

  const firstTitle = String(
    entries[0][TRACKER_CONFIG.titleHeader] || ""
  ).trim();

  const dashboard = handleTrackerGetParameters_({
    action: "dashboard"
  });

  const history = handleTrackerGetParameters_({
    action: "recentHistory",
    limit: "5"
  });

  const duplicate = handleTrackerGetParameters_({
    action: "checkDuplicate",
    title: firstTitle
  });

  Logger.log(
  "Test title: " + firstTitle
);

Logger.log(
  "Duplicate response: " + JSON.stringify(duplicate, null, 2)
);

  const missingAction = handleTrackerGetParameters_({});

  const invalidAction = handleTrackerGetParameters_({
    action: "deleteAll"
  });

  const results = {
    dashboardPassed:
      dashboard.ok === true &&
      dashboard.data !== undefined,

    historyPassed:
      history.ok === true &&
      Array.isArray(history.data) &&
      history.data.length <= 5,

duplicatePassed:
  duplicate.ok === true &&
  Array.isArray(duplicate.data) &&
  duplicate.data.length > 0,

    missingActionRejected:
      missingAction.ok === false,

    invalidActionRejected:
      invalidAction.ok === false
  };

  results.allPassed = Object.values(results).every(
    value => value === true
  );

  Logger.log(JSON.stringify(results, null, 2));

  if (!results.allPassed) {
    throw new Error(
      "One or more GET handler tests failed. Check the execution log."
    );
  }

  return results;
}

function testFrontendDataContract() {
  const dashboard = calculateDashboardData();
  const history = getRecentWatchHistory(3);

  Logger.log(
    "FRONTEND_DASHBOARD_SCHEMA:\n" +
    JSON.stringify(dashboard, null, 2)
  );

  Logger.log(
    "FRONTEND_HISTORY_SAMPLE:\n" +
    JSON.stringify(history, null, 2)
  );
}


/** Legacy append helper retained for compatibility; web writes are handled by the final doPost router. */
function appendWatchedEntry_(input) {
  const lock = LockService.getScriptLock();

  if (!lock.tryLock(10000)) {
    throw new Error("Another save is in progress. Please try again.");
  }

  try {
    const title = String(input.title || "").trim();
    const type = String(input.type || "").trim();
    const language = String(input.language || "").trim();
    const startDate = String(input.startDate || "").trim();
    const endDate = String(input.endDate || "").trim();
    const ratingRaw = input.rating;
    const watchTimeRaw = input.watchTime;
    const genre = String(input.genre || "").trim();
    const observations = String(input.observations || "").trim();
    const allowDuplicate = input.allowDuplicate === true;

    // Validate text fields.
    if (!title || title.length > 200) {
      throw new Error("Title is required and must be at most 200 characters.");
    }
    if (!["Movie", "Series"].includes(type)) {
      throw new Error("Type must be Movie or Series.");
    }
    if (language.length > 100 || genre.length > 250 || observations.length > 5000) {
      throw new Error("One or more text fields exceed the allowed length.");
    }

    // Validate dates strictly as YYYY-MM-DD.
    const context = getWatchedDataContext_();
    const timezone = getTrackerTimeZone_(context.spreadsheet);

    function parseInputDate_(value, fieldName, required) {
      if (!value && !required) return "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error(fieldName + " must be a valid YYYY-MM-DD date.");
      }

      const parsed = Utilities.parseDate(value, timezone, "yyyy-MM-dd");
      const normalized = Utilities.formatDate(parsed, timezone, "yyyy-MM-dd");

      if (normalized !== value) {
        throw new Error(fieldName + " is not a valid calendar date.");
      }
      return parsed;
    }

    const startDateValue = parseInputDate_(startDate, "Start date", true);
    const endDateValue = parseInputDate_(endDate, "End date", false);

    if (endDateValue && endDateValue.getTime() < startDateValue.getTime()) {
      throw new Error("End date cannot be earlier than start date.");
    }

    // Validate watch time as a positive whole number of minutes.
    const watchTime = Number(watchTimeRaw);
    if (!Number.isInteger(watchTime) || watchTime < 1 || watchTime > 100000) {
      throw new Error("Watch time must be a whole number from 1 to 100000 minutes.");
    }

    // Rating is optional; when supplied it must be between 0 and 10.
    let rating = "";
    if (ratingRaw !== "" && ratingRaw !== null && ratingRaw !== undefined) {
      rating = Number(ratingRaw);
      if (!Number.isFinite(rating) || rating < 0 || rating > 10) {
        throw new Error("Rating must be between 0 and 10.");
      }
    }

    // Check for existing titles while holding the lock.
    const titleKey = title.toLocaleLowerCase();
    const titleIndex = context.columnIndex[TRACKER_CONFIG.titleHeader];
    const typeIndex = context.columnIndex[TRACKER_CONFIG.typeHeader];

    const matches = context.values.slice(1).some(row => {
      const existingTitle = String(row[titleIndex] || "").trim();
      const existingType = String(row[typeIndex] || "").trim();
      return existingTitle &&
        ["Movie", "Series"].includes(existingType) &&
        existingTitle.toLocaleLowerCase() === titleKey;
    });

    if (matches && !allowDuplicate) {
      throw new Error("A title with this name already exists. Confirm Add Anyway to proceed.");
    }

    // Build a row using the sheet's actual header order.
    const rowData = {
      "Timestamp": new Date(),
      "Movie/Series Name": title,
      "Movie or Series?": type,
      "Language": language,
      "Start Date": startDateValue,
      "End Date": endDateValue,
      "Rating": rating,
      "Watch Time": watchTime,
      "Genre": genre,
      "Observations": observations
    };

    const headers = context.headers;
    const row = headers.map(header =>
      Object.prototype.hasOwnProperty.call(rowData, header) ? rowData[header] : ""
    );

    // Insert immediately after the last real viewing entry.
    // This keeps any summary rows below the data from being overwritten.
    let lastEntrySheetRow = 1; // Row 1 is the header.
    for (let i = 1; i < context.values.length; i++) {
      const existingTitle = String(context.values[i][titleIndex] || "").trim();
      const existingType = String(context.values[i][typeIndex] || "").trim();

      if (existingTitle && ["Movie", "Series"].includes(existingType)) {
        lastEntrySheetRow = i + 1; // Convert array index to sheet row number.
      }
    }

    context.sheet.insertRowAfter(lastEntrySheetRow);
    context.sheet.getRange(lastEntrySheetRow + 1, 1, 1, headers.length).setValues([row]);

    return {
      saved: true,
      title: title,
      type: type,
      timestamp: Utilities.formatDate(new Date(), timezone, "yyyy-MM-dd'T'HH:mm:ss")
    };

  } finally {
    lock.releaseLock();
  }
}

/** Manual validation test: does not write to the spreadsheet. */
function testAddEntryValidationOnly() {
  const invalid = [
    { title: "", type: "Movie", startDate: "2026-10-28", watchTime: 100 },
    { title: "Test", type: "Unknown", startDate: "2026-10-28", watchTime: 100 },
    { title: "Test", type: "Movie", startDate: "2026-02-30", watchTime: 100 },
    { title: "Test", type: "Movie", startDate: "2026-10-28", watchTime: 0 },
    { title: "Test", type: "Movie", startDate: "2026-10-28", endDate: "2026-10-27", watchTime: 100 }
  ];

  const results = invalid.map((input, index) => {
    try {
      // Validate through a shared validation helper in a future refactor.
      // This test intentionally does not call appendWatchedEntry_.
      return { test: index + 1, expected: "rejected", result: "not executed" };
    } catch (error) {
      return { test: index + 1, expected: "rejected", result: "rejected" };
    }
  });

  Logger.log(JSON.stringify(results, null, 2));
  return results;
}




/* ===== Check-in / completion workflow ===== */

const WORKFLOW_HEADERS = ["Entry ID", "Status"];

function ensureWorkflowColumns_() {
  const ctx = getWatchedDataContext_();
  let lastCol = ctx.sheet.getLastColumn();
  WORKFLOW_HEADERS.forEach(header => {
    if (!ctx.headers.includes(header)) {
      lastCol++;
      ctx.sheet.getRange(1, lastCol).setValue(header);
      ctx.headers.push(header);
      ctx.columnIndex[header] = lastCol - 1;
    }
  });
  return getWatchedDataContext_();
}

function readWatchedEntries() {
  const context = getWatchedDataContext_();
  const index = context.columnIndex;
  const timezone = getTrackerTimeZone_(context.spreadsheet);
  const entries = [];
  for (let i = 1; i < context.values.length; i++) {
    const row = context.values[i];
    const title = String(row[index[TRACKER_CONFIG.titleHeader]] ?? "").trim();
    const type = String(row[index[TRACKER_CONFIG.typeHeader]] ?? "").trim().toLowerCase();
    if (!title || !["movie", "series"].includes(type)) continue;
    const entry = {};
    TRACKER_CONFIG.requiredHeaders.forEach(header => {
      entry[header] = serializeCell_(row[index[header]], header, timezone);
    });
    entry["Entry ID"] = index["Entry ID"] === undefined ? "" : String(row[index["Entry ID"]] || "");
    entry["Status"] = index["Status"] === undefined
      ? "COMPLETED"
      : String(row[index["Status"]] || "COMPLETED").trim().toUpperCase();
    if (!["IN_PROGRESS", "COMPLETED"].includes(entry["Status"])) entry["Status"] = "COMPLETED";
    entry[TRACKER_CONFIG.titleHeader] = title;
    entries.push(entry);
  }
  return entries;
}

function getInProgressEntries() {
  return readWatchedEntries()
    .filter(entry => entry["Status"] === "IN_PROGRESS")
    .sort((a, b) => String(b["Timestamp"]).localeCompare(String(a["Timestamp"])));
}

function appendWorkflowEntry_(input, status) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error("Another save is in progress. Please try again.");
  try {
    const title = String(input.title || "").trim();
    const type = String(input.type || "").trim();
    const language = String(input.language || "").trim();
    const startDate = String(input.startDate || "").trim();
    const endDate = String(input.endDate || "").trim();
    const ratingRaw = input.rating;
    const watchRaw = input.watchTime;
    const genre = String(input.genre || "").trim();
    const observations = String(input.observations || "").trim();
    if (!title || title.length > 200) throw new Error("Title is required (maximum 200 characters).");
    if (!["Movie", "Series"].includes(type)) throw new Error("Type must be Movie or Series.");
    if (language.length > 100 || genre.length > 250 || observations.length > 5000) throw new Error("A text field is too long.");
    const ctx = ensureWorkflowColumns_();
    const tz = getTrackerTimeZone_(ctx.spreadsheet);
    function parseDate(value, label, required) {
      if (!value && !required) return "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(label + " must be YYYY-MM-DD.");
      const d = Utilities.parseDate(value, tz, "yyyy-MM-dd");
      if (Utilities.formatDate(d, tz, "yyyy-MM-dd") !== value) throw new Error(label + " is invalid.");
      return d;
    }
    const start = parseDate(startDate, "Start date", true);
    const end = parseDate(endDate, "End date", false);
    if (end && end.getTime() < start.getTime()) throw new Error("End date cannot be earlier than start date.");
    let rating = "";
    let watchTime = "";
    if (status === "COMPLETED") {
      watchTime = Number(watchRaw);
      if (!Number.isInteger(watchTime) || watchTime < 1 || watchTime > 100000) throw new Error("Watch time must be 1–100000 whole minutes.");
      if (ratingRaw !== "" && ratingRaw !== null && ratingRaw !== undefined) {
        rating = Number(ratingRaw);
        if (!Number.isFinite(rating) || rating < 0 || rating > 10) throw new Error("Rating must be between 0 and 10.");
      }
    }
    const titleKey = title.toLocaleLowerCase();
    const titleCol = ctx.columnIndex[TRACKER_CONFIG.titleHeader];
    const matches = ctx.values.slice(1).some(row => {
      const existingTitle = String(row[titleCol] || "").trim().toLocaleLowerCase();
      const existingStatus = String(row[ctx.columnIndex["Status"]] || "COMPLETED").toUpperCase();
      return existingTitle === titleKey &&
        (status === "COMPLETED" || existingStatus === "IN_PROGRESS");
    });
    if (matches && input.allowDuplicate !== true) {
      throw new Error(status === "IN_PROGRESS"
        ? "This title is already in progress."
        : "A title with this name already exists. Confirm Add Anyway to proceed.");
    }
    const rowData = {
      "Timestamp": new Date(),
      "Movie/Series Name": title,
      "Movie or Series?": type,
      "Language": language,
      "Start Date": start,
      "End Date": end,
      "Rating": rating,
      "Watch Time": watchTime,
      "Genre": genre,
      "Observations": observations,
      "Entry ID": Utilities.getUuid(),
      "Status": status
    };
    const row = ctx.headers.map(h => Object.prototype.hasOwnProperty.call(rowData, h) ? rowData[h] : "");
    let lastRow = 1;
    for (let i = 1; i < ctx.values.length; i++) {
      if (String(ctx.values[i][titleCol] || "").trim()) lastRow = i + 1;
    }
    ctx.sheet.insertRowAfter(lastRow);
    ctx.sheet.getRange(lastRow + 1, 1, 1, row.length).setValues([row]);
    return { saved: true, entryId: rowData["Entry ID"], title, status };
  } finally {
    lock.releaseLock();
  }
}

function completeWorkflowEntry_(input) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error("Another save is in progress. Please try again.");
  try {
    const entryId = String(input.entryId || "").trim();
    if (!entryId) throw new Error("Entry ID is required.");
    const ctx = ensureWorkflowColumns_();
    const idCol = ctx.columnIndex["Entry ID"];
    const statusCol = ctx.columnIndex["Status"];
    const rowIndex = ctx.values.findIndex((row, i) => i > 0 && String(row[idCol] || "") === entryId);
    if (rowIndex < 1) throw new Error("The in-progress entry could not be found. Refresh and try again.");
    if (String(ctx.values[rowIndex][statusCol] || "").toUpperCase() !== "IN_PROGRESS") {
      throw new Error("This entry is no longer in progress.");
    }
    const tz = getTrackerTimeZone_(ctx.spreadsheet);
    const endText = String(input.endDate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(endText)) throw new Error("End date is required.");
    const end = Utilities.parseDate(endText, tz, "yyyy-MM-dd");
    if (Utilities.formatDate(end, tz, "yyyy-MM-dd") !== endText) throw new Error("End date is invalid.");
    const start = toCalendarDate_(ctx.values[rowIndex][ctx.columnIndex["Start Date"]], tz);
    const endCal = toCalendarDate_(end, tz);
    if (!start || endCal.utc < start.utc) throw new Error("End date cannot be earlier than start date.");
    const watchTime = Number(input.watchTime);
    if (!Number.isInteger(watchTime) || watchTime < 1 || watchTime > 100000) throw new Error("Watch time must be 1–100000 whole minutes.");
    let rating = "";
    if (input.rating !== "" && input.rating !== null && input.rating !== undefined) {
      rating = Number(input.rating);
      if (!Number.isFinite(rating) || rating < 0 || rating > 10) throw new Error("Rating must be between 0 and 10.");
    }
    const sheetRow = rowIndex + 1;
    ctx.sheet.getRange(sheetRow, ctx.columnIndex["End Date"] + 1).setValue(end);
    ctx.sheet.getRange(sheetRow, ctx.columnIndex["Watch Time"] + 1).setValue(watchTime);
    ctx.sheet.getRange(sheetRow, ctx.columnIndex["Rating"] + 1).setValue(rating);
    ["Genre", "Observations"].forEach(header => {
      if (input[header.toLowerCase()] !== undefined) {
        ctx.sheet.getRange(sheetRow, ctx.columnIndex[header] + 1).setValue(String(input[header.toLowerCase()] || "").trim());
      }
    });
    ctx.sheet.getRange(sheetRow, statusCol + 1).setValue("COMPLETED");
    return { saved: true, entryId, status: "COMPLETED" };
  } finally {
    lock.releaseLock();
  }
}

function doPost(e) {
  try {
    const raw = e && e.parameter && e.parameter.payload;
    if (!raw) throw new Error("Missing request payload.");
    const request = JSON.parse(raw);
    const payload = request.payload || {};
    const action = String(request.action || "").trim().replace(/[\s_-]+/g, "").toLowerCase();
    let data;
    if (action === "addentry") {
      data = appendWorkflowEntry_(payload, "COMPLETED");
    } else if (action === "checkinentry" || action === "checkin") {
      data = appendWorkflowEntry_(payload, "IN_PROGRESS");
    } else if (action === "completeentry" || action === "completewatching") {
      data = completeWorkflowEntry_(payload);
    } else {
      throw new Error("Unsupported write action.");
    }
    return ContentService.createTextOutput(JSON.stringify({ ok: true, data }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(error && error.message || error) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

