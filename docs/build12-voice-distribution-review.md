# Build 12 voice distribution review

Current edge-tts output is a test asset, not evidence of commercial distribution rights.
Microsoft Azure product terms explicitly grant commercial use of prebuilt neural speech output to paid-tier TTS customers only:
https://www.microsoft.com/licensing/terms/product/MicrosoftAzure/all
Microsoft Q&A on Edge Read Aloud: https://learn.microsoft.com/en-us/answers/questions/6073502/commercial-licensing-clarification-edge-read-aloud

Before shipping the paid app, obtain written rights for existing JA/EN and VI clips or regenerate them via a paid Azure Speech resource (or another explicitly licensed voice provider). No paid resource is provisioned and no charges authorized in this change. Do not infer output rights from the edge-tts source-code license.

Build 12 verification workflow can test the engineering pipeline. TestFlight signing/upload requires the existing dispatch workflow and a reviewed asset set. The new dedicated browser check covers 16 locale selections, seven views each (112 screenshots), persistent Vietnamese selection, and decoding all 186 MP3s. It does not replace native device listening or human review of screenshot quality.
