# First local model failure

In the first live local-model pilot the opening Bengaluru request produced an interrupted chat reply. The next quantity edit found an empty cart. An isolated replay against Qwen3 0.6B Q8_0 hit the model output validator with the following error.

```text
ZodError
origin string
code too_big
maximum 50
path cuisine
```

The local decoding grammar permitted an unrestricted cuisine string. A small model overgenerated beyond the response schema. The revised local router selects a bounded function name and cuisine from enumerations, with dish entities recovered from the user text. The hosted adapter also validates returned arguments. The controller owns all mutations. Keep the original request in the live eval as a regression case.
