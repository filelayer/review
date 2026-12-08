await supabase.storage.createBucket('documents', { public: true, fileSizeLimit: '10MB' });
