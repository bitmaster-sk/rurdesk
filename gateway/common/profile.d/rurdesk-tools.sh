# A login shell resets PATH, which would hide the tools prepared for the agent.
if [ -n "$RURDESK_TOOL_PATH" ]; then
    PATH="$RURDESK_TOOL_PATH"
    export PATH
fi
