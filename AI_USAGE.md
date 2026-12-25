# Krikbuzz Live – AI Usage Log

## 1. AI Tools Used

### ChatGPT
Used as a development assistant for:
- Understanding project requirements.
- Debugging React and Node.js errors.
- Reviewing and improving backend code.
- Implementing and troubleshooting API functionality.
- Understanding WebSocket communication.
- Preparing project documentation.
- Testing guidance and code explanations.

### Google Gemini API
Integrated into the application for the Ask the Match feature.

## 2. AI Feature Implementation

### Ask the Match

The application sends the user's question and supplied match context to the Gemini API.

The prompt instructs the model to:
- Answer using only the supplied match data.
- Avoid inventing scores or match statistics.
- Clearly identify unavailable information.
- Provide concise answers.

The backend handles API errors and quota-related failures.

## 3. AI Limitations

- Gemini responses depend on external API availability and usage limits.
- The application prompt encourages grounded answers but does not guarantee that hallucinations are impossible.
- Ball-by-ball commentary currently uses rule-based generation.
- Chat moderation currently uses keyword filtering rather than an LLM moderation model.

## 4. Human Verification

AI-assisted code and suggestions were reviewed, integrated and tested during development.

Application functionality was verified through manual testing.

## 5. Responsible AI Usage

- API credentials are stored in environment variables.
- Secrets are excluded from Git tracking.
- AI responses are generated using supplied match context.
- External API failures are handled gracefully.

