// Core-Audio-Prozess-Taps, mit schmaler C-Schnittstelle für src/macos/capture.rs. Ablauf wie in tools/macos-probe
// (auf macOS 26 erprobt): Tap anlegen, in ein privates Aggregatgerät hängen, dessen Eingang lesen.
#import <AppKit/AppKit.h>
#import <CoreAudio/AudioHardware.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <Foundation/Foundation.h>
#include <dlfcn.h>
#include <libproc.h>
#include <stdlib.h>
#include <string.h>

// muss zu den Gegenstücken in capture.rs passen
typedef struct {
    uint32_t object;
    int32_t pid;
    int32_t owner;
    int32_t playing;
    int32_t regular;
    char name[256];
    char bundle[256];
} RelayProcess;

typedef void (*RelaySamples)(void *context, const float *interleaved, uint32_t frames, uint32_t channels);

enum { RELAY_FRAMES = 8192, RELAY_CHANNELS = 8 };

typedef struct {
    AudioObjectID tap;
    AudioObjectID aggregate;
    AudioDeviceIOProcID proc;
    uint32_t channels;
    int interleaved;
    RelaySamples callback;
    void *context;
    float scratch[RELAY_FRAMES * RELAY_CHANNELS];
} RelayTap;

static AudioObjectPropertyAddress address(AudioObjectPropertySelector selector) {
    AudioObjectPropertyAddress a = {selector, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyElementMain};
    return a;
}

static OSStatus readValue(AudioObjectID object, AudioObjectPropertySelector selector, void *value, UInt32 size) {
    AudioObjectPropertyAddress a = address(selector);
    return AudioObjectGetPropertyData(object, &a, 0, NULL, &size, value);
}

static NSString *readString(AudioObjectID object, AudioObjectPropertySelector selector) {
    CFStringRef value = NULL;
    if (readValue(object, selector, &value, sizeof(value)) != noErr || value == NULL) return @"";
    return (NSString *)CFBridgingRelease(value);
}

// Welches Programm ist für diesen Prozess verantwortlich? Nicht Teil der öffentlichen Schnittstelle, deshalb zur Laufzeit
// gesucht; fehlt die Funktion einmal, steht jeder Hilfsprozess für sich.
static pid_t responsible(pid_t pid) {
    typedef pid_t (*Lookup)(pid_t);
    static Lookup lookup;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ lookup = (Lookup)dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid"); });
    pid_t owner = lookup ? lookup(pid) : pid;
    return owner > 0 ? owner : pid;
}

static void copyText(char *target, size_t size, NSString *text) {
    target[0] = 0;
    // schneidet sauber an Zeichengrenzen ab
    NSUInteger used = 0;
    [text getBytes:target maxLength:size - 1 usedLength:&used encoding:NSUTF8StringEncoding options:0
             range:NSMakeRange(0, text.length) remainingRange:NULL];
    target[used] = 0;
}

int32_t relay_processes(RelayProcess *out, int32_t capacity, int32_t *status) {
    @autoreleasepool {
        AudioObjectPropertyAddress a = address(kAudioHardwarePropertyProcessObjectList);
        UInt32 size = 0;
        OSStatus result = AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &a, 0, NULL, &size);
        if (result != noErr) { *status = result; return -1; }
        AudioObjectID *ids = calloc(size / sizeof(AudioObjectID) + 1, sizeof(AudioObjectID));
        result = AudioObjectGetPropertyData(kAudioObjectSystemObject, &a, 0, NULL, &size, ids);
        if (result != noErr) { free(ids); *status = result; return -1; }
        int32_t count = 0;
        for (UInt32 i = 0; i < size / sizeof(AudioObjectID) && count < capacity; i++) {
            pid_t pid = -1;
            if (readValue(ids[i], kAudioProcessPropertyPID, &pid, sizeof(pid)) != noErr || pid <= 0) continue;
            UInt32 playing = 0;
            readValue(ids[i], kAudioProcessPropertyIsRunningOutput, &playing, sizeof(playing));

            NSRunningApplication *own = [NSRunningApplication runningApplicationWithProcessIdentifier:pid];
            BOOL isApp = own != nil && own.activationPolicy == NSApplicationActivationPolicyRegular;
            // ein Programm mit eigener Oberfläche steht für sich, auch wenn ein anderes es gestartet hat
            pid_t owner = isApp ? pid : responsible(pid);
            NSRunningApplication *app = owner == pid ? own : [NSRunningApplication runningApplicationWithProcessIdentifier:owner];

            NSString *name = app.localizedName;
            if (name.length == 0) {
                char buffer[256] = {0};
                proc_name(owner, buffer, sizeof(buffer));
                name = [NSString stringWithUTF8String:buffer] ?: @"";
            }
            NSString *bundle = app.bundleIdentifier ?: readString(ids[i], kAudioProcessPropertyBundleID);

            RelayProcess *p = &out[count++];
            p->object = ids[i];
            p->pid = pid;
            p->owner = owner;
            p->playing = playing != 0;
            p->regular = app != nil && app.activationPolicy == NSApplicationActivationPolicyRegular;
            copyText(p->name, sizeof(p->name), name);
            copyText(p->bundle, sizeof(p->bundle), bundle);
        }
        free(ids);
        return count;
    }
}

// Kennung des Standard-Ausgabegeräts: ändert sie sich (Kopfhörer), muss der Tap neu angelegt werden
int32_t relay_output_device(char *out, int32_t capacity) {
    @autoreleasepool {
        AudioDeviceID device = kAudioObjectUnknown;
        if (readValue(kAudioObjectSystemObject, kAudioHardwarePropertyDefaultOutputDevice, &device, sizeof(device)) != noErr) return 0;
        copyText(out, (size_t)capacity, readString(device, kAudioDevicePropertyDeviceUID));
        return 1;
    }
}

static OSStatus onAudio(AudioObjectID device, const AudioTimeStamp *now, const AudioBufferList *input, const AudioTimeStamp *inputTime,
                        AudioBufferList *output, const AudioTimeStamp *outputTime, void *client) {
    RelayTap *t = client;
    UInt32 wanted = t->interleaved ? 1 : t->channels;
    if (input == NULL || input->mNumberBuffers < wanted) return noErr;
    // hat das Ausgabegerät selbst Eingänge (Headset), stehen diese vorn: der Tap liegt hinten
    const AudioBuffer *first = &input->mBuffers[input->mNumberBuffers - wanted];
    if (first->mData == NULL) return noErr;
    if (t->interleaved) {
        uint32_t frames = first->mDataByteSize / (sizeof(float) * t->channels);
        t->callback(t->context, first->mData, frames, t->channels);
        return noErr;
    }
    uint32_t frames = first->mDataByteSize / sizeof(float);
    if (frames > RELAY_FRAMES) frames = RELAY_FRAMES;
    for (uint32_t c = 0; c < t->channels; c++) {
        const float *source = first[c].mData;
        for (uint32_t f = 0; f < frames; f++) t->scratch[f * t->channels + c] = source ? source[f] : 0;
    }
    t->callback(t->context, t->scratch, frames, t->channels);
    return noErr;
}

// Reihenfolge: anhalten, IOProc, Aggregatgerät, Tap. Danach wird der Callback nicht mehr aufgerufen.
void relay_tap_close(RelayTap *t) {
    if (t == NULL) return;
    if (t->aggregate != kAudioObjectUnknown) {
        if (t->proc != NULL) {
            AudioDeviceStop(t->aggregate, t->proc);
            AudioDeviceDestroyIOProcID(t->aggregate, t->proc);
        }
        AudioHardwareDestroyAggregateDevice(t->aggregate);
    }
    if (t->tap != kAudioObjectUnknown) AudioHardwareDestroyProcessTap(t->tap);
    free(t);
}

RelayTap *relay_tap_open(const uint32_t *objects, int32_t count, int32_t exclude, int32_t mute, RelaySamples callback, void *context,
                         double *rate, int32_t *status, int32_t *step) {
    @autoreleasepool {
        NSMutableArray<NSNumber *> *list = [NSMutableArray array];
        for (int32_t i = 0; i < count; i++) [list addObject:@(objects[i])];
        CATapDescription *description = exclude ? [[CATapDescription alloc] initStereoGlobalTapButExcludeProcesses:list]
                                                : [[CATapDescription alloc] initStereoMixdownOfProcesses:list];
        NSUUID *uuid = [NSUUID UUID];
        description.UUID = uuid;
        description.name = @"Discord Relay";
        [description setPrivate:YES];
        // „hier stumm“: macOS schaltet das Original selbst stumm, solange dieser Tap gelesen wird
        description.muteBehavior = mute ? CATapMutedWhenTapped : CATapUnmuted;

        RelayTap *t = calloc(1, sizeof(RelayTap));
        t->callback = callback;
        t->context = context;

#define CHECK(call, number) do { OSStatus r = (call); if (r != noErr) { *status = r; *step = (number); relay_tap_close(t); return NULL; } } while (0)
        CHECK(AudioHardwareCreateProcessTap(description, &t->tap), 1);

        AudioStreamBasicDescription format = {0};
        CHECK(readValue(t->tap, kAudioTapPropertyFormat, &format, sizeof(format)), 2);
        if (!(format.mFormatFlags & kAudioFormatFlagIsFloat) || format.mBitsPerChannel != 32 || format.mChannelsPerFrame == 0
            || format.mChannelsPerFrame > RELAY_CHANNELS) {
            CHECK(kAudioDeviceUnsupportedFormatError, 2);
        }
        t->channels = format.mChannelsPerFrame;
        t->interleaved = !(format.mFormatFlags & kAudioFormatFlagIsNonInterleaved);
        *rate = format.mSampleRate;

        AudioDeviceID output = kAudioObjectUnknown;
        CHECK(readValue(kAudioObjectSystemObject, kAudioHardwarePropertyDefaultOutputDevice, &output, sizeof(output)), 3);
        NSString *outputUID = readString(output, kAudioDevicePropertyDeviceUID);

        NSDictionary *aggregate = @{
            @kAudioAggregateDeviceNameKey : @"Discord Relay",
            @kAudioAggregateDeviceUIDKey : [[NSUUID UUID] UUIDString],
            @kAudioAggregateDeviceMainSubDeviceKey : outputUID,
            @kAudioAggregateDeviceIsPrivateKey : @YES,
            @kAudioAggregateDeviceIsStackedKey : @NO,
            @kAudioAggregateDeviceTapAutoStartKey : @YES,
            @kAudioAggregateDeviceSubDeviceListKey : @[ @{@kAudioSubDeviceUIDKey : outputUID} ],
            @kAudioAggregateDeviceTapListKey : @[ @{@kAudioSubTapDriftCompensationKey : @YES, @kAudioSubTapUIDKey : uuid.UUIDString} ],
        };
        CHECK(AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)aggregate, &t->aggregate), 4);
        CHECK(AudioDeviceCreateIOProcID(t->aggregate, onAudio, t, &t->proc), 5);
        CHECK(AudioDeviceStart(t->aggregate, t->proc), 6);
#undef CHECK
        return t;
    }
}
