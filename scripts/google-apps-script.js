/**
 * Google Apps Script — Auto-send new Google Sheet rows to your Lead Conversion Engine.
 * 
 * SETUP:
 * 1. Open your Google Sheet
 * 2. Go to Extensions → Apps Script
 * 3. Paste this entire script
 * 4. Replace YOUR_RAILWAY_URL with your deployed Railway URL
 * 5. Click "Save"
 * 6. Run "createTrigger" once from the menu (Run → createTrigger) to set up the auto-trigger
 * 
 * EXPECTED SHEET COLUMNS (in order, Row 1 = headers):
 *   A: Timestamp
 *   B: Name
 *   C: Phone Number
 *   D: Age
 *   E: Are you a student or working?
 *   F: What's your current situation honestly?
 *   G: What interests you most?
 *   H: How soon are you looking to start?
 *   I: Can I reach out personally if I find something that fits you?
 *   J: Level
 * 
 * Adjust column letters below if your sheet layout is different.
 */

const API_URL = 'YOUR_RAILWAY_URL'; // e.g. https://lead-conversion-engine.up.railway.app

/**
 * Triggered automatically when a new form response is submitted.
 * Sends the row data to your Node.js backend.
 */
function onFormSubmit(e) {
  const row = e.values;

  // Map columns to fields (adjust indices if your columns differ)
  const payload = {
    name:               row[1] || '',
    phone_number:       row[2] || '',
    age:                row[3] || '',
    occupation_status:  row[4] || '',
    current_situation:  row[5] || '',
    interest:           row[6] || '',
    urgency:            row[7] || '',
    permission:         row[8] || '',
    level:              row[9] || '',
  };

  // Skip if no phone number
  if (!payload.phone_number) {
    Logger.log('Skipped row — no phone number');
    return;
  }

  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  try {
    const response = UrlFetchApp.fetch(API_URL + '/leads/ingest', options);
    Logger.log('Response: ' + response.getContentText());
  } catch (error) {
    Logger.log('Error sending lead: ' + error.toString());
  }
}

/**
 * Run this function ONCE to create the form-submit trigger.
 * Go to Run → createTrigger in the Apps Script editor.
 */
function createTrigger() {
  ScriptApp.newTrigger('onFormSubmit')
    .forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet())
    .onFormSubmit()
    .create();
  Logger.log('Trigger created successfully!');
}

/**
 * Optional: Manual test function.
 * Sends a test lead to verify your backend is working.
 */
function testSendLead() {
  const testPayload = {
    name: 'Test User',
    phone_number: '2348012345678',
    age: '22',
    occupation_status: 'Student',
    current_situation: 'Looking to make money online',
    interest: 'Digital Marketing',
    urgency: 'Immediately',
    permission: 'Yes',
    level: '300',
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(testPayload),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(API_URL + '/leads/ingest', options);
  Logger.log('Test response: ' + response.getContentText());
}
